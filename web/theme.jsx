import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
function storedTheme() {
  try {
    return localStorage.getItem("open-artifact:theme") === "light"
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}
function apply(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#0b0b0c" : "#fafafa");
}
apply(storedTheme());
export function ThemeToggle() {
  const [theme, setTheme] = useState(storedTheme);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        setTheme(next);
        apply(next);
        try {
          localStorage.setItem("open-artifact:theme", next);
        } catch {}
      }}
    >
      {theme === "dark" ? (
        <Sun aria-hidden="true" />
      ) : (
        <Moon aria-hidden="true" />
      )}
    </Button>
  );
}
