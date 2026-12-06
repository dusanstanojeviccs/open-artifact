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
