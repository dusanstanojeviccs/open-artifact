import {
  Copy,
  Ellipsis,
  Eye,
  Link,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function LibraryMenu({ artifact, busy, onAction }) {
  const items = [
    ["pin", artifact.pinned ? "Unpin" : "Pin", artifact.pinned ? PinOff : Pin],
    ["rename", "Rename", Pencil],
    ["duplicate", "Duplicate", Copy],
    ["copy", "Copy link", Link],
    ["share", "Share Link", Users],
    ["activity", "View Activity", Eye],
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className="artifact-options"
          variant="ghost"
          size="icon"
          id={`options-${artifact.id}`}
          aria-label={`Options for ${artifact.title}`}
          disabled={busy}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="artifact-menu"
        align="end"
        collisionPadding={8}
      >
        {items.map(([action, label, Icon]) => (
          <DropdownMenuItem
            key={action}
            onSelect={() => onAction(action, artifact)}
          >
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => onAction("delete", artifact)}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
