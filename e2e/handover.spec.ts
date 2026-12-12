import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const routing = "Pass to the nurse or on-call clinician per local policy";

function room(page: Page, label: string) {
  return page.getByRole("article").filter({ has: page.getByRole("heading", { name: label, exact: true }) });
}

function confirm(page: Page) {
  return page.getByRole("button", { name: "Confirm handover" });
}

async function paste(page: Page, transcript: string) {
  await page.getByRole("button", { name: "Paste handover" }).click();
  await page.getByRole("textbox", { name: "Transcript" }).fill(transcript);
  await page.getByLabel("Shift end (local)", { exact: true }).fill("2026-12-12T22:00");
  await page.getByRole("button", { name: "Check handover" }).click();
}

async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations).toEqual([]);
}

async function capture(page: Page, name: string) {
  await expect(page).toHaveTitle("Loose Ends");
  await expect(page.locator("#brand")).toHaveText("Loose Ends");
  await expect(page.locator("#brand")).toBeInViewport();
  expect(page.viewportSize()).toEqual({ width: 1600, height: 1000 });
  await page.screenshot({ path: "screenshots/" + name + ".png" });
}

test("answers each type of gap and confirms into the time-ordered Night shift view", async ({ page }) => {
  const [script, stylesheet, html] = await Promise.all([
    page.waitForResponse(/\/loose-ends\/assets\/[^/]+\.js$/),
    page.waitForResponse(/\/loose-ends\/assets\/[^/]+\.css$/),
    page.goto("./"),
  ]);
  expect([html?.status(), script.status(), stylesheet.status()]).toEqual([200, 200, 200]);
  await expect(page).toHaveURL(/\/loose-ends\/$/);
  await expect(page.locator('script[type="module"]')).toHaveAttribute("src", /^\.\/assets\//);
  await expect(page.locator('link[rel="stylesheet"]')).toHaveAttribute("href", /^\.\/assets\//);
  await expect(page.getByRole("heading", { name: "2 room cards need answers" })).toBeVisible();
  await expect(page.locator(".connector:visible")).toHaveCount(3);
  await expect(confirm(page)).toBeDisabled();
  await expect(confirm(page)).toHaveAccessibleDescription("Answer or pass on 3 gaps first");
  await expect(page.getByText("Answer or pass on 3 gaps first", { exact: true })).toBeVisible();
  await expect(confirm(page)).toHaveCSS("border-top-style", "dashed");
  const disabledFill = await confirm(page).evaluate((button) => getComputedStyle(button).backgroundColor);
  await checkAccessibility(page);
  await capture(page, "01-review");

  await room(page, "Room 3").getByRole("button", { name: "Show transcript for Room 3" }).click();
  await expect(page.locator(".source:focus")).toContainText("Room 3 asked for a spare blanket.");
  const meal = room(page, "Room 6");
  const fluids = meal.getByRole("button", { name: "No", exact: true });
  await fluids.focus();
  await page.keyboard.press("Space");
  await expect(fluids).toHaveAttribute("aria-pressed", "true");
  await expect(fluids).toBeFocused();
  await expect(confirm(page)).toBeDisabled();
  await expect(confirm(page)).toHaveAccessibleDescription("Answer or pass on 2 gaps first");

  await meal.getByRole("button", { name: "Set time" }).click();
  await page.getByLabel("Time", { exact: true }).fill("22:05");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(page.getByRole("heading", { name: "1 room card needs answers" })).toBeVisible();
  await expect(confirm(page)).toBeDisabled();
  await expect(confirm(page)).toHaveAccessibleDescription("Answer or pass on 1 gap first");

  await room(page, "Room 9").getByRole("button", { name: "Assign owner" }).click();
  await page.getByLabel("Staff role").selectOption("maintenance");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(confirm(page)).toBeEnabled();
  await expect(confirm(page)).toHaveAccessibleDescription("");
  await expect(confirm(page)).toHaveCSS("border-top-style", "solid");
  await expect(confirm(page)).not.toHaveCSS("background-color", disabledFill);
  await capture(page, "03-ready");

  await confirm(page).click();
  await expect(page.getByRole("heading", { name: "Night shift", exact: true })).toBeFocused();
  await expect(page.locator("#pending > li h2")).toHaveText(["Room 6", "Room 3", "Room 9"]);
  await expect(page.locator(".pending-time")).toHaveText(["22:05", "22:15", "22:45"]);
  const carriedAnswer = page.locator(".pending-facts div").filter({ hasText: "Fluid intake recorded" });
  await expect(carriedAnswer.locator("dd")).toHaveText("No");
  await expect(page.locator("#pending > li").last()).toContainText("Maintenance");
  await checkAccessibility(page);
  await capture(page, "04-night-shift");
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(fluids).toHaveAttribute("aria-pressed", "true");
  await expect(confirm(page)).toBeEnabled();
});

test("keeps labelled gap actions aligned and transcript and card details readable", async ({ page }) => {
  await page.goto("./");
  const groups = page.locator(".gap-actions");
  await expect(groups.getByRole("button", { name: /^Pass on unresolved — / })).toHaveText([
    "Pass on", "Pass on", "Pass on",
  ]);
  const actions = await groups.evaluateAll((nodes) =>
    nodes.map((node) => Array.from(node.querySelectorAll("button"), (button) => {
      const { width, height, right } = button.getBoundingClientRect();
      return { width, height, right };
    })));
  expect(actions.flat().every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
  expect(new Set(actions.map((buttons) => buttons.at(-1)?.right)).size).toBe(1);
  expect(new Set(actions.map((buttons) => buttons.at(-2)?.right)).size).toBe(1);

  for (const [label, detail] of [["Room 6", "Night staff"], ["Room 9", "22:45"]]) {
    const facts = room(page, label).locator(".card-heading .card-detail");
    await expect(facts).toHaveText(detail);
    const { fontSize, distanceFromRoom } = await facts.evaluate((node) => ({
      fontSize: parseFloat(getComputedStyle(node).fontSize),
      distanceFromRoom: node.getBoundingClientRect().left - node.previousElementSibling!.getBoundingClientRect().right,
    }));
    expect(fontSize).toBeGreaterThanOrEqual(20);
    expect(distanceFromRoom).toBeGreaterThan(0);
    expect(distanceFromRoom).toBeLessThanOrEqual(24);
  }
  const continuations = page.locator(".quote-continuation");
  await expect(continuations).toHaveText([
    "Due at 22:15 by night shift.",
    "Night shift will re-check.",
    "Reported to maintenance. Re-check at 22:45.",
  ]);
  expect(await continuations.evaluateAll((nodes) =>
    nodes.every((node) => parseFloat(getComputedStyle(node).fontSize) >= 20))).toBe(true);

  const clocks = page.locator(".source-clock");
  await expect(clocks).toHaveText(["21:44", "21:47", "21:52"]);
  const times = await clocks.evaluateAll((nodes) => nodes.map((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const { left, width } = range.getBoundingClientRect();
    return { left, width, font: getComputedStyle(node).fontFamily };
  }));
  expect(times.every(({ font }) => font.includes("monospace"))).toBe(true);
  expect(times.every(({ left, width }) => left === times[0].left && width === times[0].width)).toBe(true);
});

test("shows a microphone with the Speak label and still lets staff choose an owner", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", { value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined });
  });
  await page.goto("./");
  const speak = room(page, "Room 9").getByRole("button", { name: "Speak owner" });
  await expect(speak).toHaveText("Speak");
  const icon = speak.locator("svg");
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute("aria-hidden", "true");
  await speak.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toContainText("On-device speech recognition is unavailable");
  await dialog.getByLabel("Staff role").selectOption("maintenance");
  await dialog.getByRole("button", { name: "Save answer" }).click();
  await expect(room(page, "Room 9").getByRole("button", { name: "Maintenance" })).toBeFocused();
});

test("explains why confirmation is disabled when no cards are found", async ({ page }) => {
  await page.goto("./");
  await paste(page, "Everyone else is settled for the night.");
  await expect(page.getByRole("heading", { name: "No action cards found" })).toBeVisible();
  await expect(page.getByText("Check a handover with action cards first")).toBeVisible();
  await expect(confirm(page)).toBeDisabled();
  await expect(confirm(page)).toHaveAccessibleDescription("Check a handover with action cards first");
});

test("passes and reopens individual gaps, and shows outstanding questions after confirmation", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Paste handover" }).click();
  await page.getByLabel("Load an example").selectOption({ label: "Missing time" });
  await page.getByRole("button", { name: "Check handover" }).click();
  const pass = page.getByRole("button", { name: /Pass on unresolved — What time/ });
  await pass.click();
  await page.keyboard.press("Escape");
  await expect(pass).toBeFocused();
  await expect(confirm(page)).toBeDisabled();
  await pass.click();
  await page.getByRole("dialog").getByRole("button", { name: "Pass on unresolved", exact: true }).click();
  await expect(confirm(page)).toBeEnabled();
  await expect(confirm(page)).toHaveAccessibleDescription("");

  const reopen = page.getByRole("button", { name: /Reopen gap — What time/ });
  await expect(reopen).toHaveText("Reopen gap");
  await reopen.click();
  await page.getByRole("dialog").getByRole("button", { name: "Reopen gap", exact: true }).click();
  await expect(confirm(page)).toBeDisabled();
  await expect(confirm(page)).toHaveAccessibleDescription("Answer or pass on 1 gap first");

  await pass.click();
  await page.getByRole("dialog").getByRole("button", { name: "Pass on unresolved", exact: true }).click();
  await confirm(page).click();
  const action = page.locator("#pending > li");
  await expect(action).toContainText("No time set");
  await expect(action).toContainText("Passed on unresolved");
  await expect(action).toContainText("What time will the night shift re-check?");
});

test("loads each bundled example and allows assigning a missing room", async ({ page }) => {
  await page.goto("./");
  for (const [label, count] of [
    ["Missing time", 1], ["Missing owner", 1], ["Vague “later”", 2], ["Medication", 2], ["Missing room", 1],
  ] as const) {
    await page.getByRole("button", { name: "Paste handover" }).click();
    await page.getByLabel("Load an example").selectOption({ label });
    await expect(page.getByLabel("Shift end (UTC+09:00)", { exact: true })).toHaveValue("2026-12-12T21:00");
    await expect(page.getByRole("textbox", { name: "Transcript" })).not.toHaveValue("");
    await page.getByRole("button", { name: "Check handover" }).click();
    await expect(page.getByRole("article")).toHaveCount(count);
    await expect(confirm(page)).toBeDisabled();
  }

  const unassigned = room(page, "Room unassigned");
  await unassigned.getByRole("button", { name: "Choose room" }).click();
  await page.getByLabel("Room", { exact: true }).selectOption("8");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(room(page, "Room 8")).toHaveCount(1);
  await expect(confirm(page)).toBeEnabled();
});

test("preserves medication and symptom observations with only the local policy routing", async ({ page }) => {
  await page.goto("./");
  const medication = "Room 11 said medication was already taken.";
  const symptoms = "Room 8 said she felt dizzy and had chest tightness.";
  await paste(page, [medication, symptoms].join("\n"));
  for (const [label, observation] of [["Room 11", medication], ["Room 8", symptoms]]) {
    const card = room(page, label);
    await expect(card.locator(".observation")).toHaveText(observation);
    await expect(card.locator(".routing")).toHaveText(routing);
    await expect(card.locator(".card-detail, .gap-question")).toHaveCount(0);
    await expect(card.locator(":scope > p")).toHaveText([observation, routing]);
  }
  await capture(page, "05-clinical-routing");
  await confirm(page).click();
  await expect(page.locator("#pending .observation")).toHaveText([medication, symptoms]);
  await expect(page.locator("#pending .routing")).toHaveText([routing, routing]);
  await expect(page.locator("#pending .pending-time")).toHaveText(["No time set", "No time set"]);
});

test("keeps untimed, wrapped clinical transcript lines connected to their cards", async ({ page }) => {
  await page.goto("./");
  await paste(page, [
    "Room 11 said medication was already taken.",
    "Room 8 said she felt dizzy and had chest tightness.",
  ].join("\n"));
  await expect(page.locator(".source-clock")).toHaveText(["No time said", "No time said"]);
  for (const width of [1600, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.locator(".connector:visible")).toHaveCount(2);
    const rows = await page.locator(".review-row").evaluateAll((nodes) => nodes.map((row) => {
      const quote = document.createRange();
      quote.selectNodeContents(row.querySelector(".quote-lead")!);
      return {
        lines: quote.getClientRects().length,
        source: row.querySelector(".source")!.getBoundingClientRect().toJSON(),
        connector: row.querySelector(".connector")!.getBoundingClientRect().toJSON(),
        card: row.querySelector(".card")!.getBoundingClientRect().toJSON(),
      };
    }));
    for (const { lines, source, connector, card } of rows) {
      expect(lines).toBeGreaterThan(1);
      if (width > 660) {
        expect(connector.width).toBeGreaterThanOrEqual(32);
        expect(connector.right).toBeCloseTo(card.left, 0);
        expect(connector.top + connector.height / 2).toBeCloseTo(card.top + card.height / 2, 0);
      } else {
        expect(connector.top).toBeCloseTo(source.bottom, 0);
        expect(connector.bottom).toBeCloseTo(card.top, 0);
      }
    }
  }
});

test("sorts actual due timestamps across midnight and puts undated actions last", async ({ page }) => {
  await page.goto("./");
  await paste(page, [
    "Room 2 asked for a spare blanket. Due at 00:15 by night shift.",
    "Room 4 heater fault. Reported to maintenance. Re-check at 23:45 by maintenance.",
    "Room 11 said medication was already taken.",
  ].join("\n"));
  await confirm(page).click();
  await expect(page.locator("#pending > li h2")).toHaveText(["Room 4", "Room 2", "Room 11"]);
  await expect(page.locator(".pending-time")).toHaveText(["23:45", "00:15 · 2026-12-13", "No time set"]);
});

test("explains unsupported local recording and allows paste", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-12T06:00:00+09:00"));
  await page.addInitScript(() => {
    class RemoteOnly {
      constructor() { throw new Error("A cloud-only recognizer must never be constructed."); }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: RemoteOnly });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "On-device speech recognition is unavailable" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Transcript" })).toBeFocused();
  await checkAccessibility(page);
  await capture(page, "02-input");
  await page.getByRole("textbox", { name: "Transcript" }).fill("Room 6 refused dinner.");
  await page.getByRole("button", { name: "Check handover" }).click();
  await expect(room(page, "Room 6")).toBeVisible();
  await expect(confirm(page)).toBeDisabled();
});

test("starts recognition only on request, shows live text and checks the corrected draft locally", async ({ page }) => {
  await page.addInitScript(() => {
    class LocalSpeech {
      static async available(options: { processLocally: boolean }) {
        if (!options.processLocally) throw new Error("On-device recognition is required.");
        return "available";
      }
      processLocally = false;
      onresult?: (event: object) => void;
      onend?: () => void;
      start() {
        if (!this.processLocally) throw new Error("Audio must stay on the device.");
        document.documentElement.dataset.listening = "true";
        window.addEventListener("speech-interim", () => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "Room six" } }] });
        });
      }
      stop() {
        this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Room 6 refused dinner." } }] });
        this.onend?.();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: LocalSpeech });
  });

  const requests: { url: string; method: string }[] = [];
  page.on("request", (request) => requests.push({ url: request.url(), method: request.method() }));
  await page.goto("./");
  const documentRoot = page.locator("html");
  await expect(documentRoot).not.toHaveAttribute("data-listening");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(documentRoot).toHaveAttribute("data-listening", "true");
  await page.evaluate(() => window.dispatchEvent(new Event("speech-interim")));
  await expect(page.locator("#interim")).toHaveText("Room six");
  await expect(page.getByRole("button", { name: "Check handover" })).toBeDisabled();
  await page.getByRole("button", { name: "Stop recording" }).click();
  const field = page.getByRole("textbox", { name: "Transcript" });
  await expect(field).toHaveValue("Room 6 refused dinner.");
  await field.fill("Room 7 refused dinner.");
  await page.getByRole("button", { name: "Check handover" }).click();
  await expect(room(page, "Room 7")).toBeVisible();
  expect(requests.every(({ url, method }) => new URL(url).origin === new URL(page.url()).origin && method === "GET")).toBe(true);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await page.reload();
  await expect(room(page, "Room 7")).toHaveCount(0);
  await expect(room(page, "Room 6")).toBeVisible();
});

test.describe("tablet", () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [[1024, 768], [768, 1024]]) {
    test("keeps both columns and 44px actions usable on a " + width + "×" + height + " tablet", async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("./");
      const layout = await page.locator(".review-row").first().evaluate((row) => {
        const [source, card] = Array.from(row.children).map((node) => node.getBoundingClientRect());
        return { sourceRight: source.right, cardLeft: card.left, scrollWidth: document.documentElement.scrollWidth };
      });
      expect(layout.cardLeft).toBeGreaterThan(layout.sourceRight);
      expect(layout.scrollWidth).toBe(width);
      const undersized = await page.getByRole("button").evaluateAll((buttons) =>
        buttons.filter((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width < 44 || rect.height < 44;
        }).map((button) => button.textContent));
      expect(undersized).toEqual([]);
      await expect(page.getByRole("button", { name: "Confirm handover" })).toBeInViewport();
      await room(page, "Room 6").getByRole("button", { name: "Yes", exact: true }).tap();
      await expect(room(page, "Room 6").getByRole("button", { name: "Yes", exact: true })).toHaveAttribute("aria-pressed", "true");
    });
  }
});
