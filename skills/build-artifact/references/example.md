# Shared counter

Call `create_artifact` with the following fields (serialize them into JSON for MCP):

`title`: Shared counter

`initial_state`: `{"count":0,"lastEditedBy":null}`

`source`:
```jsx
import {useState} from 'react';
import {useArtifact,useQueryParam} from '@artifact/sdk';
export default function App() {
  const {state,action,actor,can_edit,refresh} = useArtifact();
  const [tab,setTab] = useQueryParam('tab','counter');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function add() {
    setBusy(true); setError('');
    try { await action('increment',{by:1}); }
    catch(e) { setError(e.message); try { await refresh(); } catch {} }
    finally { setBusy(false); }
  }
  return <main>
    <small>SHARED COUNTER</small><h1>Make it count.</h1>
    <p>Welcome, {actor.name}.</p>
    <nav><button onClick={()=>setTab('counter')}>Counter</button>
      <button onClick={()=>setTab('activity')}>Activity</button></nav>
    {tab==='activity' ? <p>Last updated by {state.lastEditedBy || 'nobody yet'}.</p>
      : <section><output aria-label="Count">{state.count}</output>
        <button disabled={busy||!can_edit} onClick={add}>Add one</button></section>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
```

`css`:
```css
body{margin:0;background:#f2f1e9;color:#293d31;font-family:system-ui}
main{max-width:640px;margin:auto;padding:64px 32px}
small{font-size:10px;letter-spacing:2px}h1{font:48px Georgia,serif}
nav{display:flex;gap:8px;margin:30px 0}button{padding:12px 22px;border:1px solid #a5b79e;border-radius:6px;background:#e3eadc;color:inherit;cursor:pointer}
section{display:flex;align-items:center;gap:32px}output{font:96px Georgia,serif}
button:disabled{opacity:.5;cursor:default}[role=alert]{color:#a43b2c}
```

`actions`:
```json
{
  "increment": {
    "source": "state.count += input.by; state.lastEditedBy = actor.name; return state;",
    "input_schema": {
      "type": "object",
      "properties": {"by": {"type": "integer", "minimum": 1, "maximum": 10}},
      "required": ["by"],
      "additionalProperties": false
    }
  }
}
```

After creation, open the returned URL, add one, and reload. Switch to Activity and verify `?tab=activity` survives reload and browser Back. Use `get_artifact` to confirm `state.count` and `revision` increased. Create a share for a second person and confirm actions persist their server-assigned name.

## Browser review

For a project design variation, capture the reference in the local browser at the target viewport with device scale factor 1. Send the PNG bytes as base64 from that file, without a data URL prefix. Repository paths identify the source material for the author. Include supported media in the artifact with `upload_asset` when needed.

Save a flow for each state you want to revisit. This example assumes the artifact uses a button named Terminal, a heading named Terminal hero, and a visible saved-choice status.

```json
{
  "artifact_id": "<artifact UUID>",
  "name": "Terminal hero, mobile",
  "viewport": {"width": 390, "height": 844},
  "steps": [
    {"op": "click", "role": "button", "name": "Terminal"},
    {"op": "visible", "role": "heading", "name": "Terminal hero"},
    {"op": "click", "role": "button", "name": "Pick Terminal"},
    {"op": "text", "role": "status", "name": "Favorite", "value": "Terminal"},
    {"op": "reload"},
    {"op": "text", "role": "status", "name": "Favorite", "value": "Terminal"}
  ]
}
```

Pass that object to `save_artifact_check`. Use `run_artifact_checks({artifact_id,names:["Terminal hero, mobile"]})` to replay it at its saved viewport after a code update. Use `review_artifact_design({artifact_id,reference:"Homepage mobile",names:["Paper hero, mobile","Terminal hero, mobile"]})` for a side-by-side image at the reference dimensions. Each flow runs on a separate writable copy. The `text` assertion waits for visible text containing the supplied value. Browser reports include completed step counts, runtime errors and accessibility trees. Screenshot images appear in MCP content blocks.
