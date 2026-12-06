import { useState } from "react";
import { useArtifact, useQueryParam } from "@artifact/sdk";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import { Calendar } from "@/components/ui/calendar";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Check } from "lucide-react";

export default function App() {
  const { state, action, can_edit } = useArtifact();
  const [tab, setTab] = useQueryParam("tab", "checklist");
  const [note, setNote] = useState(state.note || ""),
    [reviewed, setReviewed] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Date>();
  async function save() {
    setBusy(true);
    setError("");
    try {
      await action("save", { note });
      toast.success("Note saved");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Release checklist
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Review the plan and leave a shared note.
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">Review settings</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Release settings</DialogTitle>
              <DialogDescription>
                These controls are local drafts until you save.
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-3">
              <Switch id="notifications" />
              <Label htmlFor="notifications">Notifications</Label>
            </div>
            <DialogClose asChild>
              <Button>Done</Button>
            </DialogClose>
          </DialogContent>
        </Dialog>
      </header>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="checklist">Checklist</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
        </TabsList>
        <TabsContent value="checklist" className="mt-5 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Before launch</CardTitle>
              <CardDescription>
                {reviewed
                  ? "1 of 1 checks complete."
                  : "0 of 1 checks complete."}{" "}
                Checklist selections are local drafts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Progress
                value={reviewed ? 100 : 0}
                aria-label="Release progress"
              />
              <div className="flex items-center gap-3">
                <Checkbox
                  id="review"
                  checked={reviewed}
                  onCheckedChange={(v) => setReviewed(v === true)}
                />
                <Label htmlFor="review">Review the release notes</Label>
              </div>
              <div className="space-y-2">
                <Label htmlFor="priority">Priority</Label>
                <Select defaultValue="normal">
                  <SelectTrigger id="priority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="note">Shared note</Label>
                <Input
                  id="note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              <Button onClick={save} disabled={!can_edit || busy}>
                <Check aria-hidden="true" />
                {busy ? "Saving…" : "Save note"}
              </Button>
              <p aria-live="polite" className="text-sm">
                Saved note: {state.note || "None yet"}
              </p>
              {error && <p role="alert">{error}</p>}
            </CardContent>
          </Card>
          <Accordion type="single" collapsible>
            <AccordionItem value="details">
              <AccordionTrigger>What is shared?</AccordionTrigger>
              <AccordionContent>
                Everyone with access sees the saved note.
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </TabsContent>
        <TabsContent value="schedule" className="mt-5">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={setSelected}
            className="rounded-lg border"
            aria-label="Release date"
          />
        </TabsContent>
      </Tabs>
      <SidebarProvider className="min-h-0">
        <SidebarTrigger aria-label="Toggle sidebar" />
        <p className="text-sm text-muted-foreground">
          Workspace navigation preview
        </p>
      </SidebarProvider>
      <Toaster duration={1200} />
    </main>
  );
}
