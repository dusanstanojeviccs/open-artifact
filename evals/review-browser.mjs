import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function reviewBrowser({ browser, call, client }) {
  const viewport = { width: 390, height: 844 };
  const page = await browser.newPage({ viewport });
  try {
    const logoPath = "website/public/brand/openartifact.svg";
    const logo = await readFile(logoPath, "utf8");
    await page.setContent("<main>" + logo + "<h1>Small apps</h1></main>");
    const png = (await page.screenshot()).toString("base64");
    const reference = "Homepage mobile";
    await call("save_project_reference", {
      name: reference,
      viewport,
      components: ["website/pages/index.jsx"],
      styles: [],
      assets: [logoPath],
      png_base64: png,
    });
    const saved = await client.callTool({
      name: "get_project_reference",
      arguments: { name: reference },
    });
    assert.deepEqual(saved.structuredContent.assets, [logoPath]);
    assert.equal(saved.content[1].data, png);
    const truncated = await client.callTool({
      name: "save_project_reference",
      arguments: {
        ...saved.structuredContent,
        png_base64: Buffer.from(png, "base64")
          .subarray(0, 40)
          .toString("base64"),
      },
    });
    assert.equal(truncated.isError, true);
    assert.deepEqual((await call("get_project_reference")).names, [reference]);
    const modes = ["Paper", "Terminal", "Board"];
    const { artifact_id } = await call("create_artifact", {
      title: "Review picker",
      source: `import {useArtifact,useQueryParam} from "@artifact/sdk";
        export default function App(){
          const {state,action}=useArtifact();
          const [view,setView]=useQueryParam("view","Paper");
          return <main><img alt="Open Artifact" width="56" src={${JSON.stringify("data:image/svg+xml;base64," + Buffer.from(logo).toString("base64"))}}/>
            {${JSON.stringify(modes)}.map(x=><button key={x} onClick={()=>setView(x)}>{x}</button>)}
            <h1>{view} hero</h1><button onClick={()=>action("pick",{view})}>Pick {view}</button>
            <output aria-label="Favorite">{state.favorite}</output>
            <input aria-label="Direction" onKeyDown={e=>{if(e.key==="Enter")setView(e.currentTarget.value)}} />
            <button onClick={()=>{throw Error("Picker render diagnostic")}}>Report error</button></main>;
        }`,
      initial_state: { favorite: "None" },
      actions: {
        pick: {
          source: "state.favorite=input.view;return state;",
          input_schema: {
            type: "object",
            properties: { view: { type: "string" } },
            required: ["view"],
          },
        },
      },
    });
    await call("attach_project_reference", { artifact_id, name: reference });
    assert.deepEqual(
      (await call("get_project_reference", { artifact_id })).names,
      [reference],
    );
    const check = (name, steps) =>
      call("save_artifact_check", {
        artifact_id,
        name,
        steps,
        viewport: { width: 800, height: 600 },
      });
    for (const mode of modes)
      await check(mode, [
        { op: "click", role: "button", name: mode },
        { op: "visible", role: "heading", name: mode + " hero" },
        { op: "click", role: "button", name: "Pick " + mode },
        { op: "text", role: "status", name: "Favorite", value: mode },
        { op: "reload" },
        { op: "text", role: "status", name: "Favorite", value: mode },
      ]);
    await call("update_artifact", {
      artifact_id,
      expected_version: 1,
      css: "main{padding:16px}",
    });
    assert.equal(
      (await call("list_artifact_checks", { artifact_id })).checks.length,
      3,
    );
    const replay = await call("run_artifact_checks", {
      artifact_id,
      names: ["Terminal"],
    });
    assert.equal(replay.passed, true, JSON.stringify(replay));
    assert.deepEqual(replay.reports[0].viewport, { width: 800, height: 600 });
    const review = await client.callTool({
      name: "review_artifact_design",
      arguments: { artifact_id, reference, names: modes },
    });
    const report = review.structuredContent;
    assert.equal(
      report?.passed,
      true,
      JSON.stringify(report || review.content[0]),
    );
    assert.equal(report.version, 2);
    assert.deepEqual(
      report.reports.map((r) => r.name),
      modes,
    );
    for (const r of report.reports) {
      assert.deepEqual(r.viewport, viewport);
      assert.deepEqual(r.rendered_viewport, viewport);
      assert.equal(r.completed, 6);
      assert.match(r.accessibility, /Open Artifact/);
    }
    const jpeg = review.content[1];
    assert.equal(jpeg.mimeType, "image/jpeg");
    const size = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/jpeg;base64," + data;
      await img.decode();
      return [img.width, img.height];
    }, jpeg.data);
    assert.deepEqual(size, [4 * viewport.width, viewport.height + 40]);
    assert.deepEqual((await call("get_artifact", { artifact_id })).state, {
      favorite: "None",
    });
    const keyboard = await call("test_artifact_ui", {
      artifact_id,
      steps: [
        { op: "fill", role: "textbox", name: "Direction", value: "Board" },
        { op: "press", role: "textbox", name: "Direction", value: "Enter" },
        { op: "visible", role: "heading", name: "Board hero" },
      ],
    });
    assert.equal(keyboard.passed, true, JSON.stringify(keyboard));
    const crashed = await call("test_artifact_ui", {
      artifact_id,
      steps: [{ op: "click", role: "button", name: "Report error" }],
    });
    assert.equal(crashed.passed, false);
    assert.match(
      crashed.reports[0].errors.join(" "),
      /Picker render diagnostic/,
    );
    const failure = await call("test_artifact_ui", {
      artifact_id,
      steps: [{ op: "click", role: "button", name: "Missing" }],
    });
    assert.equal(failure.passed, false);
    assert.equal(failure.reports[0].completed, 0);
    assert.match(failure.reports[0].errors.join(" "), /Missing/);
  } finally {
    await page.close();
  }
}
