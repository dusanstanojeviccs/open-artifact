# Editable shadcn components

Every new artifact owns a snapshot of 56 shadcn/ui components plus `lib/utils.ts` and `hooks/use-mobile.ts`. These are vendored MIT-licensed sources, not visual imitations. They use Tailwind 4 and Radix/Base UI primitives. Editing one artifact never edits the catalog or another artifact. Existing artifacts created before component support opt in on their first `update_components` call.

## Discover and modify

1. `list_components({artifact_id})` lists that artifact's files. Omitting the ID lists defaults.
2. `get_component({artifact_id,path:"components/ui/button.tsx"})` returns the actual source and version. Optional `version` inspects old source. `get_artifact` returns `component_files` without flooding the response with every component's source.
3. Edit the retrieved source. Preserve existing exports and accessible behavior unless the request calls for a deliberate change.
4. Publish one atomic patch:

```json
{
  "artifact_id": "ARTIFACT_UUID",
  "expected_version": 3,
  "components": {
    "components/ui/button.tsx": "FULL_UPDATED_TSX_SOURCE",
    "components/ProjectSummary.tsx": "FULL_NEW_TSX_SOURCE"
  },
  "source": "UPDATED_APP_SOURCE_IF_NEEDED",
  "css": ":root { --primary: #17613c; --primary-foreground: #fff; --radius: .75rem; }"
}
```

Call `update_components` with that object. `source` and `css` are optional; omit them to preserve existing values. `update_artifact` accepts the same `components` patch. Null deletes a file, but removing a file referenced by another module fails compilation. An invalid patch changes nothing, including CSS and live state. On 409, retrieve current source and merge intentionally.

Module paths are virtual, within `components/`, `hooks/`, or `lib/`, ending in `.tsx`, `.ts`, `.jsx`, or `.js`. No absolute paths, traversal segments, or server files. Maximum 128 files, 64 KB per file, 2 MB combined. Imports use `@/components/ProjectSummary` or relative paths that stay within the artifact. The App itself remains the `source` field, not a component file.

## Use the components

```jsx
import {useArtifact,useQueryParam} from '@artifact/sdk';
import {Button} from '@/components/ui/button';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {Card,CardHeader,CardTitle,CardContent} from '@/components/ui/card';
import {Check} from 'lucide-react';

export default function App() {
  const {state} = useArtifact();
  const [tab,setTab] = useQueryParam('tab','summary');
  return <main className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10">
    <h1 className="text-3xl font-semibold">Project notes</h1>
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList><TabsTrigger value="summary">Summary</TabsTrigger>
        <TabsTrigger value="details">Details</TabsTrigger></TabsList>
      <TabsContent value="summary"><Card><CardHeader><CardTitle>Current note</CardTitle></CardHeader>
        <CardContent>{state.note || 'No note saved yet.'}</CardContent></Card></TabsContent>
      <TabsContent value="details"><p>Everyone with access can read this note.</p></TabsContent>
    </Tabs>
  </main>;
}
```

Available UI files: accordion, alert, alert-dialog, aspect-ratio, avatar, badge, breadcrumb, button, button-group, calendar, card, carousel, chart, checkbox, collapsible, combobox, command, context-menu, dialog, direction, drawer, dropdown-menu, empty, field, form, hover-card, input, input-group, input-otp, item, kbd, label, menubar, native-select, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, select, separator, sheet, sidebar, skeleton, slider, sonner, spinner, switch, table, tabs, textarea, toggle, toggle-group, tooltip. Compose date pickers from Calendar + Popover and data tables from Table; those are recipes rather than separate supplied modules.

Allowed package imports: `react`, `lucide-react`, `radix-ui`, `@base-ui/react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `cmdk`, `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `@hookform/resolvers/zod`, `react-resizable-panels`, `recharts`, `sonner`, `vaul`, `zod`, `mdast-util-from-markdown`, `mdast-util-mdx`, `micromark-extension-mdxjs`, and `@artifact/sdk`. Other package subpaths are not implicitly allowed. The exact pinned versions are in the repository's `package.json`/lockfile. No packages are installed during artifact builds.

The Docker image contains these packages and their transitive dependencies, React DOM, Tailwind's compiler/native scanner, and esbuild. The compiler bundles only local files into each saved artifact version. Do not invoke npm/npx, a shadcn installer, or a CDN. Modify the existing component source through MCP. Missing imports fail instead of fetching a package; new package support requires a new server image.

## Theme and behavior

Set semantic tokens in the artifact's `css`, using full CSS colors (`#17613c`, `oklch(...)`) rather than HSL number triplets. Common tokens: `--background`, `--foreground`, `--primary`, `--primary-foreground`, `--secondary`, `--muted`, `--muted-foreground`, `--accent`, `--border`, `--ring`, `--radius`. Use `.dark { ... }` for dark overrides; the frame initializes `.dark` from the browser's color preference. Every token applies only inside this artifact.

Tailwind scans App and all component source, so classes must be complete literals (`active ? 'bg-green-700' : 'bg-gray-200'`, not `bg-${color}-700`). The `css` field is plain CSS, not a Tailwind configuration: no `@apply`, `@plugin`, `@config`, external imports or runtime package installation. The compiler does not interpret user CSS as build configuration.

Dialog/menu/popover portals render inside the sandbox. Preserve their titles, descriptions, labels, trigger wiring, and focus behavior. Sidebar persistence was adapted to local React state because opaque frames cannot use cookies; persist its controlled `open` value through an action only when needed. Sonner uses system theme without a localStorage-based theme provider. Never add cookie/localStorage access to a component.

After changing components, inspect the artifact itself in a browser: verify the intended style, interaction, narrow layout, dark mode, keyboard focus, and errors. A successful build establishes syntax/import correctness, not a polished or semantically correct interface.
