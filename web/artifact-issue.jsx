import { useEffect, useRef, useState } from "react";
import { Copy, Check, RotateCw, X, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fixPrompt } from "./diagnostics";

export default function ArtifactIssue({ issue, recorder, onDismiss }) {
  const Container = issue.fatal ? "main" : "section";
  const [copied, setCopied] = useState(false),
    [manual, setManual] = useState(""),
    [details, setDetails] = useState(null);
  const input = useRef(null);
  useEffect(() => {
    if (manual) {
      input.current?.focus();
      input.current?.select();
    }
  }, [manual]);
  async function copy() {
    const prompt = fixPrompt(issue, recorder.read());
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setManual(prompt);
    }
  }
  return (
    <Container
      className={`artifact-issue ${issue.fatal ? "is-fatal" : ""}`}
      aria-labelledby="issue-title"
    >
      <div className="issue-content">
        <div className="issue-heading">
          <TriangleAlert aria-hidden="true" />
          <h2 id="issue-title">
            {issue.fatal
              ? "The artifact couldn’t continue"
              : issue.action
                ? "An action failed"
                : "The artifact ran into an error"}
          </h2>
          {!issue.fatal && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Dismiss error"
              onClick={onDismiss}
            >
              <X />
            </Button>
          )}
        </div>
        <p className="issue-message" role="alert">
          {issue.exception.message}
        </p>
        <p className="issue-help">
          Copy the fix prompt, then paste it into your AI.
        </p>
        <div className="issue-actions">
          <Button onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied fix prompt" : "Copy fix prompt"}
          </Button>
          <Button variant="outline" onClick={() => location.reload()}>
            <RotateCw />
            Reload artifact
          </Button>
        </div>
        <span className="sr-only" role="status">
          {copied ? "Fix prompt copied to clipboard" : ""}
        </span>
        <details
          onToggle={(event) => {
            if (event.currentTarget.open)
              setDetails({ ...issue, ...recorder.read() });
          }}
        >
          <summary>Error details</summary>
          <pre>{JSON.stringify(details || issue, null, 2)}</pre>
        </details>
        {manual && (
          <label className="manual-prompt">
            Clipboard unavailable. Copy this selected prompt:
            <Textarea
              ref={input}
              value={manual}
              readOnly
              aria-label="Fix prompt"
              rows={8}
            />
          </label>
        )}
      </div>
    </Container>
  );
}
