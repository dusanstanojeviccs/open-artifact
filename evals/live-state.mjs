import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";

export async function testLiveState({
  browser,
  call,
  client,
  origin,
  ownerCookie,
}) {
  const { artifact_id } = await call("create_artifact_from_template", {
    title: "Shared checklist",
    template_id: "todo",
    data: { tasks: [] },
  });
  const watch = (cursor, timeout_seconds = 10) =>
    call("subscribe_artifact_state", { artifact_id, cursor, timeout_seconds });
  const initial = await watch();
  assert.equal(initial.status, "snapshot");
  const invitation = await call("create_share", {
    artifact_id,
    name: "Collaborator",
    can_edit: true,
  });
  const guest = await browser.newContext();
  const ctx = await browser.newContext();
  try {
    await ctx.addCookies([
      { name: "oa_owner", value: ownerCookie.split("=")[1], url: origin },
    ]);
    const pages = await Promise.all([ctx.newPage(), guest.newPage()]);
    await Promise.all(
      pages.map(async (page, index) => {
        const connected = page
          .waitForEvent("websocket", (ws) => ws.url().endsWith("/live"))
          .then((ws) =>
            ws.waitForEvent(
              "framereceived",
              (frame) =>
                JSON.parse(frame.payload).revision === initial.cursor.revision,
            ),
          );
        await page.goto(
          index === 0
            ? origin + "/a/" + artifact_id
            : invitation.invitation_url,
        );
        await connected;
        // Only the socket can deliver remote changes for the rest of the test.
        await page.route("**/api/artifacts/*?view=runtime", (route) =>
          route.abort(),
        );
      }),
    );
    const [editor, viewer] = pages.map((p) =>
      p.frameLocator("iframe[sandbox]"),
    );
    const pending = watch(initial.cursor);
    await editor
      .getByRole("textbox", { name: "New task" })
      .fill("From browser");
    await editor.getByRole("button", { name: "Add task" }).click();
    const update = await pending;
    await expect(
      viewer.getByRole("checkbox", { name: "From browser" }),
    ).toBeVisible();
    assert.equal(update.state.tasks[0].text, "From browser");
    assert.equal(update.cursor.revision, initial.cursor.revision + 1);
    const command = {
      artifact_id,
      expected_version: update.cursor.version,
      expected_revision: update.cursor.revision,
      action: "add_task",
    };
    const edits = ["First writer", "Second writer"].map((text) => ({
      ...command,
      input: { text },
      request_id: randomUUID(),
    }));
    const race = await Promise.all(
      edits.map((args) =>
        client.callTool({ name: "run_artifact_action", arguments: args }),
      ),
    );
    assert.equal(race.filter((r) => r.isError).length, 1);
    assert.equal(
      race.find((r) => r.isError).structuredContent.code,
      "conflict",
    );
    const winner = edits[race.findIndex((r) => !r.isError)];
    const resumed = await watch(initial.cursor, 0);
    assert.equal(resumed.cursor.revision, update.cursor.revision + 1);
    await expect(
      viewer.getByRole("checkbox", { name: winner.input.text }),
    ).toBeVisible();
    await call("run_artifact_action", winner);
    assert.equal((await watch(resumed.cursor, 0)).status, "timeout");
    await viewer.getByRole("button", { name: "Rename From browser" }).click();
    await viewer.getByRole("textbox", { name: "Task name" }).fill("My draft");
    await editor.getByRole("button", { name: "Rename From browser" }).click();
    await editor
      .getByRole("textbox", { name: "Task name" })
      .fill("Collaborator edit");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(viewer.getByRole("status")).toContainText("Collaborator edit");
    await expect(
      viewer.getByRole("textbox", { name: "Task name" }),
    ).toHaveValue("My draft");
    await viewer.getByRole("button", { name: "Replace saved name" }).click();
    await expect(
      editor.getByRole("checkbox", { name: "My draft" }),
    ).toBeVisible();
    await ctx.setOffline(true);
    await expect(
      pages[0].getByText("Offline — changes cannot be saved"),
    ).toBeVisible();
    await viewer
      .getByRole("textbox", { name: "New task" })
      .fill("While disconnected");
    await viewer.getByRole("button", { name: "Add task" }).click();
    await expect(
      viewer.getByRole("checkbox", { name: "While disconnected" }),
    ).toBeVisible();
    await ctx.setOffline(false);
    await expect(
      editor.getByRole("checkbox", { name: "While disconnected" }),
    ).toBeVisible({ timeout: 12000 });
    const latest = await watch();
    const versionWait = watch(latest.cursor);
    await call("update_artifact", {
      artifact_id,
      expected_version: latest.cursor.version,
      title: "Shared tasks",
    });
    const version = await versionWait;
    assert.equal(version.cursor.version, latest.cursor.version + 1);
    assert.equal(version.cursor.revision, latest.cursor.revision);
    await expect(
      pages[1].getByText("A new version is available.", { exact: false }),
    ).toBeVisible();
    await call("revoke_share", { share_id: invitation.share_id });
    await expect(
      pages[1].getByText("Access revoked", { exact: true }),
    ).toBeVisible({ timeout: 8000 });
  } finally {
    await guest.close();
    await ctx.close();
  }
}
