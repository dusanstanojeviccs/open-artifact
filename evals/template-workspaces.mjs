import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { templateShowcase } from "../website/examples/template-showcase.mjs";

export async function testWorkspaces({ call, browser, client }) {
  for (const sample of templateShowcase) {
    const { artifact_id } = await call("create_artifact_from_template", {
      template_id: sample.template,
      title: sample.title,
      data: sample.data,
    });
    const artifact = await call("get_artifact", { artifact_id });
    assert.equal(artifact.spec.template.id, sample.template);
    if (sample.id !== "software-handbook" && sample.template !== "kanban")
      continue;
    const preview = await call("open_artifact_test", { artifact_id });
    const page = await browser.newPage({
      viewport: { width: 1080, height: 800 },
    });
    try {
      await page.goto(preview.url);
      const ui = page.frameLocator(preview.frame_selector);
      if (sample.template === "document") {
        await expect(
          ui.locator("aside").getByText("Service dates"),
        ).toBeVisible();
        await ui.getByRole("button", { name: "New page" }).click();
        const dialog = ui.getByRole("dialog");
        await dialog.getByLabel("Title").fill("Recovery");
        await dialog
          .getByRole("combobox", { name: "Section", exact: true })
          .selectOption({ label: "Operations" });
        await dialog
          .getByRole("combobox", { name: "Position", exact: true })
          .selectOption({ label: "Before Timetable refresh" });
        await dialog.getByRole("button", { name: "Create" }).click();
        const pageButton = ui.getByRole("button", {
          name: "Recovery",
          exact: false,
        });
        const operations = ui
          .locator("nav section")
          .filter({ hasText: "Operations" });
        await expect(operations.locator(".page-link").first()).toContainText(
          "Recovery",
        );
        await ui
          .getByLabel("MDX source")
          .fill(
            '## Restore\n\n<Callout title="Checkpoint">\n\nRead the **log**.\n\n</Callout>',
          );
        await ui.getByRole("button", { name: "Save page" }).click();
        await expect(ui.getByRole("button", { name: "Save page" })).toHaveCount(
          0,
        );
        const first = ui.getByRole("button", {
          name: "Your first departure",
          exact: false,
        });
        await pageButton.dragTo(first);
        const start = ui.locator("nav section").first();
        await expect(start.locator(".page-link").first()).toContainText(
          "Recovery",
        );
        await page.reload();
        await expect(
          ui.getByRole("heading", { name: "Recovery", exact: true }),
        ).toBeVisible();
        await expect(ui.locator("aside strong").first()).toHaveText(
          "Checkpoint",
        );
        const original = artifact.state.sections[0].pages[0];
        const stale = await client.callTool({
          name: "run_artifact_action",
          arguments: {
            artifact_id,
            action: "save_page",
            input: {
              page_id: original.id,
              page_version: 999,
              title: "Stale",
              mdx: "",
            },
            expected_version: artifact.version,
            expected_revision: artifact.revision,
            request_id: randomUUID(),
          },
        });
        assert.ok(stale.isError);
      } else {
        const card = ui.getByRole("article", { name: "Cover proof" });
        await card
          .getByRole("checkbox", { name: "Approve ink sample" })
          .click();
        await expect(
          card.getByRole("checkbox", { name: "Approve ink sample" }),
        ).toBeChecked();
        const shipped = ui.getByRole("region", { name: "Shipped" });
        await card.dragTo(shipped.getByRole("heading", { level: 2 }));
        await expect(
          shipped.getByRole("article", { name: "Cover proof" }),
        ).toBeVisible();
        await card.dragTo(
          shipped.getByRole("article", { name: "ISBN registration" }),
        );
        await expect(shipped.getByRole("article").first()).toHaveAttribute(
          "aria-label",
          "Cover proof",
        );
        await card
          .getByRole("button", { name: "Move Cover proof" })
          .press("ArrowLeft");
        await expect(
          ui
            .getByRole("region", { name: "In production" })
            .getByRole("article", { name: "Cover proof" }),
        ).toBeVisible();
        await card
          .getByRole("button", { name: "Move Cover proof" })
          .press("ArrowRight");
        await expect(
          shipped.getByRole("article", { name: "Cover proof" }),
        ).toBeVisible();
        await page.reload();
        await expect(
          shipped.getByRole("checkbox", { name: "Approve ink sample" }),
        ).toBeChecked();
      }
    } finally {
      await page.close();
      await call("close_artifact_test", { session_id: preview.session_id });
    }
  }
}
