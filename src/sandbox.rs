use crate::error::{Error, Result};
use rquickjs::{Context, Function, Module, Runtime};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use std::{cell::RefCell, rc::Rc};

fn runtime() -> Result<(Runtime, Context)> {
    let rt = Runtime::new().map_err(Error::internal)?;
    rt.set_memory_limit(16 * 1024 * 1024);
    rt.set_max_stack_size(256 * 1024);
    let deadline = Instant::now() + Duration::from_millis(100);
    rt.set_interrupt_handler(Some(Box::new(move || Instant::now() > deadline)));
    let ctx = Context::full(&rt).map_err(Error::internal)?;
    Ok((rt, ctx))
}

pub fn validate(source: &str) -> Result<()> {
    if source.len() > 32_000 {
        return Err(Error::bad("Action exceeds 32 KB"));
    }
    let (_rt, ctx) = runtime()?;
    // Compilation only: even code that closes the wrapper cannot run during registration.
    ctx.with(|ctx| {
        Module::declare(
            ctx,
            "action.mjs",
            format!(
                "export default function action(state,input,actor){{\"use strict\";\n{source}\n}}"
            ),
        )
        .map(|_| ())
    })
    .map_err(|_| Error::bad("Invalid JavaScript action body"))
}

#[derive(Debug)]
pub struct Execution {
    pub state: Value,
    pub logs: Vec<Value>,
}

pub fn execute(source: &str, state: &Value, input: &Value, actor: &Value) -> Result<Execution> {
    let (_rt, ctx) = runtime()?;
    // The only host callback collects bounded, execution-local diagnostic text.
    // No module loader, filesystem, network, process or environment are installed.
    let logs = Rc::new(RefCell::new(Vec::new()));
    let started = Instant::now();
    ctx.with(|ctx| -> rquickjs::Result<()> {
        let captured = logs.clone();
        let write = Function::new(ctx.clone(), move |level: String, message: String| {
            let mut entries = captured.borrow_mut();
            if entries.len() < 50 {
                let level = match level.as_str() { "debug"|"info"|"warn"|"error" => level.as_str(), _ => "log" };
                entries.push(json!({"level":level,"message":message.chars().take(800).collect::<String>(),"elapsed_ms":started.elapsed().as_millis() as u64}));
            }
        })?;
        ctx.globals().set("__writeDiagnostic", write)?;
        ctx.eval::<(), _>(r#"((write) => {
            const stringify = JSON.stringify, StringValue = String;
            const format = (value) => {
                try { return (typeof value === 'string' ? value : stringify(value)) ?? StringValue(value); }
                catch { return '[unserializable]'; }
            };
            const console = {};
            for (const level of ['debug','log','info','warn','error']) {
                console[level] = (...args) => write(level, args.slice(0, 10).map(value => format(value).slice(0, 800)).join(' ').slice(0, 800));
            }
            Object.defineProperty(globalThis, 'console', {value: Object.freeze(console)});
        })(globalThis.__writeDiagnostic); delete globalThis.__writeDiagnostic;"#)
    }).map_err(Error::internal)?;
    // Parse JSON instead of evaluating object literals (notably the special __proto__ key).
    let state = serde_json::to_string(&state.to_string())?;
    let input = serde_json::to_string(&input.to_string())?;
    let actor = serde_json::to_string(&actor.to_string())?;
    let body = serde_json::to_string(&format!("\"use strict\";\n{source}"))?;
    let code = format!(
        r#"(() => {{
        const result = (new Function('state','input','actor',{body}))(JSON.parse({state}), JSON.parse({input}), JSON.parse({actor}));
        if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.then === 'function')
            throw new Error('Return a synchronous JSON state object');
        return JSON.stringify(result, (key, value) => {{
            if (['undefined','function','symbol','bigint'].includes(typeof value) ||
                (typeof value === 'number' && !Number.isFinite(value))) throw new Error('Non-JSON state');
            return value;
        }});
    }})()"#
    );
    let output = ctx.with(|ctx| {
        ctx.eval::<String, _>(code).map_err(|_| {
            let caught = ctx.catch();
            let detail = caught
                .as_exception()
                .and_then(|e| e.message())
                .or_else(|| caught.as_string().and_then(|s| s.to_string().ok()))
                .unwrap_or_else(|| "invalid return value or resource limit".into());
            let stack = caught
                .as_exception()
                .and_then(|e| e.stack())
                .unwrap_or_default();
            Error::bad(format!(
                "Action failed: {}",
                detail.chars().take(300).collect::<String>()
            ))
            .diagnostics(
                json!({"stack":stack.chars().take(4000).collect::<String>(),"logs":*logs.borrow()}),
            )
        })
    })?;
    if output.len() > 1_000_000 {
        return Err(Error::bad("State exceeds 1 MB").diagnostics(json!({"logs":*logs.borrow()})));
    }
    let value: Value = serde_json::from_str(&output)?;
    if !value.is_object() {
        return Err(Error::bad("Actions must return a JSON state object"));
    }
    Ok(Execution {
        state: value,
        logs: logs.take(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn diagnostics_are_bounded_and_isolated_between_actions() {
        let failed = execute("console.info('before save', {count:2}); console.warn('checking'); throw new Error('Cannot save');", &json!({}), &json!({}), &json!({})).unwrap_err();
        let report = failed.2.unwrap();
        assert_eq!(report["logs"][0]["message"], "before save {\"count\":2}");
        assert_eq!(report["logs"][1]["level"], "warn");
        assert!(report["stack"].as_str().unwrap().contains("<anonymous>"));
        let output = execute(
            "for(let i=0;i<200;i++) console.log('x'.repeat(2000)); return state;",
            &json!({}),
            &json!({}),
            &json!({}),
        )
        .unwrap();
        assert_eq!(output.logs.len(), 50);
        assert_eq!(output.logs[0]["message"].as_str().unwrap().len(), 800);
        assert!(
            execute("return state;", &json!({}), &json!({}), &json!({}))
                .unwrap()
                .logs
                .is_empty()
        );
        assert!(
            execute(
                "console.log('before loop'); while(true){}",
                &json!({}),
                &json!({}),
                &json!({})
            )
            .unwrap_err()
            .2
            .is_some()
        );
    }
    #[test]
    fn isolates_and_bounds_actions() {
        assert!(validate("}); globalThis.hacked=true; (function(){").is_err());
        assert_eq!(
            execute(
                "state.count += input.by; state.who = actor.name; return state;",
                &json!({"count":0}),
                &json!({"by":2}),
                &json!({"name":"Ada"})
            )
            .unwrap()
            .state,
            json!({"count":2,"who":"Ada"})
        );
        for source in [
            "while(true) {}",
            "return process.env;",
            "return fetch('https://example.com');",
            "return 1;",
            "return undefined;",
            "return Promise.resolve({count:1});",
            "return {count:NaN};",
            "return {count:undefined};",
            "state.x = state; return state;",
            "return {x:'x'.repeat(30_000_000)};",
        ] {
            assert!(
                execute(source, &json!({}), &json!({}), &json!({})).is_err(),
                "{source}"
            );
        }
        let unusual = json!({"__proto__":{"safe":true}});
        assert_eq!(
            execute("return state;", &unusual, &json!({}), &json!({}))
                .unwrap()
                .state,
            unusual
        );
    }
}
