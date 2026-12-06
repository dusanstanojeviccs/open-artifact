use crate::error::{Error, Result};
use rquickjs::{Context, Module, Runtime};
use serde_json::Value;
use std::time::{Duration, Instant};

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

pub fn execute(source: &str, state: &Value, input: &Value, actor: &Value) -> Result<Value> {
    let (_rt, ctx) = runtime()?;
    // No host functions, module loader, filesystem, network, process or environment are installed.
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
            let detail = ctx
                .catch()
                .as_exception()
                .and_then(|e| e.message())
                .unwrap_or_else(|| "invalid return value or resource limit".into());
            Error::bad(format!(
                "Action failed: {}",
                detail.chars().take(300).collect::<String>()
            ))
        })
    })?;
    if output.len() > 1_000_000 {
        return Err(Error::bad("State exceeds 1 MB"));
    }
    let value: Value = serde_json::from_str(&output)?;
    if !value.is_object() {
        return Err(Error::bad("Actions must return a JSON state object"));
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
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
            .unwrap(),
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
            execute("return state;", &unusual, &json!({}), &json!({})).unwrap(),
            unusual
        );
    }
}
