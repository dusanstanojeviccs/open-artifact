# Shared counter

Call `create_artifact` with the following fields (serialize them into JSON for MCP):

`title`: Shared counter

`initial_state`: `{"count":0,"lastEditedBy":null}`

`source`:
```jsx
import { useState } from 'react';
import { useArtifact, useQueryParam } from '@artifact/sdk';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function App() {
  const { state, action, actor, can_edit, refresh } = useArtifact();
  const [tab, setTab] = useQueryParam('tab', 'counter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add() {
    setBusy(true);
    setError('');
    try {
      await action('increment', { by: 1 });
    } catch (e) {
      setError(e.message);
      try { await refresh(); } catch { /* Keep the action error visible. */ }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md space-y-4 p-4 sm:p-6">
      <Tabs activationMode="manual" value={tab === 'activity' ? 'activity' : 'counter'} onValueChange={setTab}>
        <TabsList aria-label="Counter views">
          <TabsTrigger value="counter">Counter</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="counter" className="flex items-center justify-between gap-4 py-4">
          <div>
            <h1 className="text-sm font-medium text-muted-foreground">Current count</h1>
            <output aria-label="Count" className="text-4xl font-semibold tabular-nums">
              {state.count}
            </output>
          </div>
          <Button onClick={add} disabled={busy || !can_edit}>Add one</Button>
        </TabsContent>
        <TabsContent value="activity" className="py-4">
          {state.lastEditedBy ? `Last updated by ${state.lastEditedBy}.` : 'No changes yet.'}
        </TabsContent>
      </Tabs>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-sm text-muted-foreground">Signed in as {actor.name}.</p>
    </main>
  );
}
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
