import "../tokens.css";
import "./styles.css";
import { NAME, TAGLINE } from "../config.js";
import {
  answerTime, check, datetimeValue, demo, dueTime, examples, facility, formatClock, formatDue,
  gapQuestions, localShiftEnd, openGaps, owner, passedGaps, roleLabel, roomLabel, routingNote,
  sourceTime, timestampPrefix, title,
} from "./review.js";
import type { Answer, Card, Gap } from "./review.js";
import { startSpeech } from "./speech.js";
import type { Recognition } from "./speech.js";

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, className = "", content = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function button(label: string, action?: () => void, className = ""): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  if (action) node.addEventListener("click", action);
  return node;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const review = byId("review");
const reviewTitle = byId("review-title");
const reviewSubtitle = byId("review-subtitle");
const reviewRows = byId("review-rows");
const confirm = byId<HTMLButtonElement>("confirm");
const confirmReason = byId("confirm-reason");
const back = byId<HTMLButtonElement>("back");
const inputDialog = byId<HTMLDialogElement>("input-dialog");
const answerDialog = byId<HTMLDialogElement>("answer-dialog");
const transcriptInput = byId<HTMLTextAreaElement>("transcript");
const shiftInput = byId<HTMLInputElement>("shift-end");
const exampleSelect = byId<HTMLSelectElement>("examples");
const recordStatus = byId("record-status");
const recordTools = byId("record-tools");
const recordStart = byId<HTMLButtonElement>("record-start");
const recordStop = byId<HTMLButtonElement>("record-stop");
const checkButton = byId<HTMLButtonElement>("check");
const interim = byId("interim");
const inputError = byId("input-error");
const answerStatus = byId("answer-status");
const answerFields = byId("answer-fields");
const answerActions = byId("answer-actions");

let { transcript, shiftEnd } = demo;
let cards = check(transcript, shiftEnd);
let exampleHandover = true;
const exampleReference = "2026-12-12T21:00";
let recording: { controller: AbortController; session?: Recognition } | undefined;
let submitAnswer: (() => void) | undefined;
let stopAnswerSpeech: (() => void) | undefined;

const answerButtons: Record<Exclude<Gap, "fluid_intake_recorded">, string> = {
  room_id: "Choose room",
  observed_time: "Set time",
  next_check_time: "Set time",
  next_check_owner: "Assign owner",
  reported_to: "Set recipient",
};

function gapQuestion(card: Card, gap: Gap): string {
  if (card.source.event_type === "heater_fault" && gap === "next_check_owner") {
    return "Who will handle the heater fault?";
  }
  return gapQuestions[gap];
}

function statusBadge(card: Card): HTMLElement {
  const count = openGaps(card).length;
  if (count) return element("span", "badge badge-gap", count === 1 ? "1 gap" : count + " gaps");
  if (passedGaps(card).length) return element("span", "badge badge-gap", "Passed on");
  return element("span", "badge badge-ready", "Ready");
}

function source(text: string, clock = "", id?: string): HTMLElement {
  const prefix = timestampPrefix(text);
  const body = prefix ? text.slice(prefix[0].length) : text;
  const row = element("div", "source");
  if (id) {
    row.id = id;
    row.tabIndex = -1;
  }
  const time = clock || prefix?.[1];
  const clockNode = time
    ? element("span", "source-clock", time)
    : element("span", "source-clock no-time", "No time said");
  const quote = element("div", "source-quote");
  const boundary = /(?<=[.!?;])\s+/.exec(body);
  quote.append(element("span", "quote-lead", body.slice(0, boundary?.index)));
  if (boundary) quote.append(element("span", "quote-continuation", body.slice(boundary.index + boundary[0].length)));
  row.append(clockNode, quote);
  if (id) {
    const connector = element("span", "connector");
    connector.setAttribute("aria-hidden", "true");
    row.append(connector);
  }
  return row;
}

function saveAnswer(card: Card, gap: Gap, value: Answer | undefined, focusId: string): void {
  if (value === undefined) delete card.answers[gap];
  else card.answers[gap] = value;
  renderReview();
  byId(focusId)?.focus();
}

function answerLabel(gap: Gap, value: string): string {
  if (gap === "room_id") return "Room " + value;
  if (gap === "next_check_time") return formatDue(value, shiftEnd);
  if (gap === "observed_time") return formatClock(value, shiftEnd);
  return roleLabel(value);
}

function gapRow(card: Card, gap: Gap): HTMLElement {
  const row = element("div", "gap-row");
  const prompt = element("p", "gap-question", gapQuestion(card, gap));
  const group = element("div", "gap-actions");
  const baseId = "gap-" + card.id + "-" + gap;
  prompt.id = baseId + "-question";
  group.setAttribute("role", "group");
  group.setAttribute("aria-labelledby", prompt.id);
  const value = card.answers[gap];

  if (value === null) {
    group.append(element("span", "badge badge-gap", "Passed on"));
  } else if (gap === "fluid_intake_recorded") {
    for (const answer of [true, false]) {
      const control = button(answer ? "Yes" : "No", () => saveAnswer(card, gap, answer, control.id), "binary");
      control.id = baseId + (answer ? "-yes" : "-no");
      control.setAttribute("aria-pressed", String(value === answer));
      group.append(control);
    }
  } else {
    const control = button(typeof value === "string" ? answerLabel(gap, value) : answerButtons[gap],
      () => openAnswer(card, gap, control.id), "edit-answer");
    control.id = baseId + "-edit";
    if (typeof value === "string") control.classList.add("answered");
    group.append(control);
    if (gap === "next_check_owner" && card.source.event_type === "heater_fault" && value === undefined) {
      const speak = button("Speak", () => openAnswer(card, gap, speak.id, true), "speak-answer");
      speak.id = baseId + "-speak";
      speak.setAttribute("aria-label", "Speak owner");
      speak.insertAdjacentHTML("afterbegin", `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <rect x="9" y="3" width="6" height="12" rx="3"></rect>
        <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"></path>
      </svg>`);
      group.append(speak);
    }
  }

  const passLabel = value === null ? "Reopen gap" : "Pass on unresolved";
  const pass = button(value === null ? passLabel : "Pass on", () => openPass(card, gap, pass.id), "pass-action");
  pass.id = baseId + "-pass";
  pass.setAttribute("aria-label", passLabel + " — " + prompt.textContent);
  group.append(pass);
  row.append(prompt, group);
  return row;
}

function renderCard(card: Card, clock: string): HTMLElement {
  const node = element("article", "card");
  const header = element("div", "card-heading");
  const sourceLink = button(clock || "Source", () => byId("source-" + card.id).focus(), "source-link");
  sourceLink.setAttribute("aria-label", (clock || "Source") + " — Show transcript for " + roomLabel(card));
  header.append(sourceLink, element("h3", "", roomLabel(card)));
  const nameRow = element("div", "card-name");
  nameRow.append(element("p", "action-name", title(card)), statusBadge(card));
  node.append(header, nameRow);

  const note = routingNote(card);
  if (note) {
    node.append(element("p", "observation", card.source.observation), element("p", "routing", note));
  } else {
    const due = dueTime(card);
    const assigned = owner(card);
    const known = [
      due && card.answers.next_check_time === undefined ? formatDue(due, shiftEnd) : "",
      assigned && card.answers.next_check_owner === undefined ? roleLabel(assigned) : "",
    ].filter(Boolean);
    if (known.length) {
      (card.source.unresolved_slots.length ? header : node).append(element("p", "card-detail", known.join(" · ")));
    }
  }
  for (const gap of card.source.unresolved_slots) node.append(gapRow(card, gap));
  return node;
}

function renderReview(): void {
  const gapCounts = cards.map((card) => openGaps(card).length);
  const rooms = gapCounts.filter(Boolean).length;
  const gaps = gapCounts.reduce((total, count) => total + count, 0);
  setText(reviewTitle, rooms
    ? rooms + (rooms === 1 ? " room card needs answers" : " room cards need answers")
    : cards.length ? "Handover ready to confirm" : "No action cards found");
  const instruction = rooms ? TAGLINE : cards.length ? "Confirm to open the Night shift view."
    : "Check the transcript for supported observations, or paste a new handover.";
  setText(reviewSubtitle, (exampleHandover ? "Example handover. " : "") + instruction);
  confirm.disabled = !cards.length || gaps > 0;
  setText(confirmReason, gaps
    ? "Answer or pass on " + gaps + (gaps === 1 ? " gap first" : " gaps first")
    : cards.length ? "" : "Check a handover with action cards first");

  const rows = document.createDocumentFragment();
  function appendUnmatched(text: string) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const row = element("div", "review-row unmatched");
      row.append(source(line.trim()));
      rows.append(row);
    }
  }
  let end = 0;
  for (const card of cards) {
    const span = card.source.source_span;
    appendUnmatched(transcript.slice(end, span.start));
    const row = element("div", "review-row");
    const clock = sourceTime(card, shiftEnd);
    row.append(source(span.text, clock, "source-" + card.id), renderCard(card, clock));
    rows.append(row);
    end = span.end;
  }
  appendUnmatched(transcript.slice(end));
  reviewRows.replaceChildren(rows);
}

function showNight(): void {
  const list = byId("pending");
  setText(byId("night-subtitle"), (exampleHandover ? "Example handover. " : "") + "Pending actions in time order.");
  const timestamp = (card: Card) => {
    const due = dueTime(card);
    return due ? Date.parse(due) : Infinity;
  };
  const pending = [...cards].sort((a, b) => timestamp(a) - timestamp(b) || a.id - b.id);
  list.replaceChildren(...pending.map((card) => {
    const item = element("li", "pending-item");
    const due = dueTime(card);
    const time = element("div", "pending-time", due ? formatDue(due, shiftEnd) : "No time set");
    const detail = element("div", "pending-detail");
    const heading = element("div", "pending-heading");
    heading.append(element("h2", "", roomLabel(card)), statusBadge(card));
    detail.append(heading, element("p", "action-name", title(card)));
    const assigned = owner(card);
    if (assigned) detail.append(element("p", "card-detail", roleLabel(assigned)));
    const note = routingNote(card);
    if (note) {
      detail.append(element("p", "observation", card.source.observation), element("p", "routing", note));
    } else {
      const observed = card.answers.observed_time ?? card.source.slot_values.observed_time;
      const fluid = card.answers.fluid_intake_recorded ?? card.source.slot_values.fluid_intake_recorded;
      const reported = card.answers.reported_to ?? card.source.slot_values.reported_to;
      const facts = element("dl", "pending-facts");
      const addFact = (label: string, value: string) => {
        const fact = element("div");
        fact.append(element("dt", "", label), element("dd", "", value));
        facts.append(fact);
      };
      if (typeof observed === "string") addFact("Observed at", formatClock(observed, shiftEnd));
      if (typeof fluid === "boolean") addFact("Fluid intake recorded", fluid ? "Yes" : "No");
      if (typeof reported === "string") addFact("Reported to", roleLabel(reported));
      if (facts.childElementCount) detail.append(facts);
    }
    const passed = passedGaps(card);
    if (passed.length) {
      const questions = element("ul", "passed-list");
      for (const gap of passed) questions.append(element("li", "", gapQuestion(card, gap)));
      detail.append(element("p", "passed-label", "Passed on unresolved"), questions);
    }
    item.append(time, detail);
    return item;
  }));
  switchView(true);
}

function switchView(night: boolean): void {
  review.hidden = night;
  byId("night").hidden = !night;
  document.querySelector<HTMLElement>(".input-actions")!.hidden = night;
  confirm.hidden = night;
  confirmReason.hidden = night;
  back.hidden = !night;
  (night ? byId("night-title") : reviewTitle).focus();
}

function setupAnswer(heading: string, question: string): void {
  setText(byId("answer-title"), heading);
  setText(byId("answer-question"), question);
  answerStatus.hidden = true;
  answerFields.replaceChildren();
  answerActions.replaceChildren(button("Cancel", closeAnswer));
  submitAnswer = undefined;
}

function closeAnswer(): void {
  stopAnswerSpeech?.();
  stopAnswerSpeech = undefined;
  answerDialog.close();
}

function finishAnswer(card: Card, gap: Gap, value: Answer | undefined, focusId: string): void {
  closeAnswer();
  saveAnswer(card, gap, value, focusId);
}

function openPass(card: Card, gap: Gap, focusId: string): void {
  const reopening = card.answers[gap] === null;
  setupAnswer(reopening ? "Reopen gap" : "Pass on unresolved", gapQuestion(card, gap));
  answerFields.append(element("p", "hint", reopening
    ? "This gap will need an answer before you confirm."
    : "This question will stay visible in the Night shift view."));
  const save = button(reopening ? "Reopen gap" : "Pass on unresolved",
    () => finishAnswer(card, gap, reopening ? undefined : null, focusId), "primary");
  answerActions.append(save);
  answerDialog.showModal();
  answerActions.querySelector("button")?.focus();
}

function openAnswer(card: Card, gap: Exclude<Gap, "fluid_intake_recorded">, focusId: string, speak = false): void {
  setupAnswer(roomLabel(card), gapQuestion(card, gap));
  const time = gap === "observed_time" || gap === "next_check_time";
  const field = time ? element("input") : element("select");
  const previous = card.answers[gap];
  field.id = "answer-field";
  field.required = true;

  if (field instanceof HTMLInputElement) {
    field.type = "time";
    if (typeof previous === "string") field.value = formatClock(previous, shiftEnd);
  } else {
    field.add(new Option(gap === "room_id" ? "Choose a room" : "Choose a staff role", ""));
    if (gap === "room_id") {
      for (const { room_id } of facility.rooms) field.add(new Option("Room " + room_id, room_id));
    } else {
      for (const { role_id } of facility.staff_roles) field.add(new Option(roleLabel(role_id), role_id));
    }
    if (typeof previous === "string") field.value = previous;
  }

  const label = element("label", "", time ? "Time" : gap === "room_id" ? "Room" : "Staff role");
  label.htmlFor = field.id;
  answerFields.append(label, field);
  submitAnswer = () => {
    const value = time ? answerTime(field.value, shiftEnd, gap) : field.value;
    if (value) finishAnswer(card, gap, value, speak ? "gap-" + card.id + "-" + gap + "-edit" : focusId);
  };
  const save = button("Save answer", undefined, "primary");
  save.type = "submit";
  answerActions.append(save);
  answerDialog.showModal();

  if (speak && field instanceof HTMLSelectElement) {
    function speakStatus(message: string) {
      setText(answerStatus, message);
      answerStatus.hidden = false;
    }
    const controller = new AbortController();
    stopAnswerSpeech = () => controller.abort();
    speakStatus("Starting on-device recognition…");
    void startSpeech(controller.signal, {
      status: (_, unavailable) => speakStatus(unavailable
        ? "On-device speech recognition is unavailable. Choose a staff role below the question."
        : "Could not hear a staff role. You can choose one from the list."),
      result: (final, partial) => {
        if (partial) speakStatus(partial);
        if (!final) return;
        const normalized = final.toLowerCase().replace(/[.!?]+$/, "").trim();
        const role = facility.staff_roles.find(({ role_id, aliases }) =>
          [role_id, role_id.replaceAll("_", " "), roleLabel(role_id).toLowerCase(), ...aliases].includes(normalized));
        if (role) field.value = role.role_id;
        speakStatus(role ? "Heard “" + final + "”. Check the selection before saving."
          : "Heard “" + final + "”. Choose a staff role from the list.");
        controller.abort();
      },
      end: () => speakStatus("Recording ended. Choose a staff role from the list."),
    }).then((session) => {
      if (session && !controller.signal.aborted) speakStatus("Listening for a staff role…");
    });
  }
  field.focus();
}

function stopRecording(): void {
  recording?.controller.abort();
  recording = undefined;
  recordStop.hidden = true;
  recordStart.hidden = false;
  checkButton.disabled = false;
  exampleSelect.disabled = false;
  interim.hidden = true;
}

function beginRecording(): void {
  if (recording) return;
  const active = { controller: new AbortController(), session: undefined as Recognition | undefined };
  recording = active;
  recordTools.hidden = false;
  recordStart.hidden = true;
  recordStop.hidden = true;
  checkButton.disabled = true;
  exampleSelect.disabled = true;
  recordStatus.hidden = false;
  setText(recordStatus, "Starting on-device recognition…");
  void startSpeech(active.controller.signal, {
    status: (message, unavailable) => {
      setText(recordStatus, message);
      if (unavailable) recordTools.hidden = true;
    },
    result: (final, partial) => {
      if (final) {
        const space = transcriptInput.value && !/\s$/.test(transcriptInput.value) ? " " : "";
        transcriptInput.setRangeText(space + final.slice(0, Math.max(0, 50_000 - transcriptInput.value.length - space.length)),
          transcriptInput.value.length, transcriptInput.value.length, "preserve");
      }
      interim.hidden = !partial;
      setText(interim, partial);
    },
    end: () => {
      if (recordStatus.textContent?.startsWith("Listening") || recordStatus.textContent === "Finishing recording…") {
        setText(recordStatus, "Recording ended. Check and correct the transcript before continuing.");
      }
      stopRecording();
      transcriptInput.focus();
    },
  }).then((session) => {
    if (recording !== active) return;
    if (session) {
      active.session = session;
      recordStop.hidden = false;
      setText(recordStatus, "Listening on this device. You can edit the transcript as you go.");
      recordStop.focus();
    } else {
      stopRecording();
      transcriptInput.focus();
    }
  });
}

function openInput(record: boolean): void {
  setText(byId("input-title"), record ? "Record handover" : "Paste handover");
  transcriptInput.value = "";
  shiftInput.value = datetimeValue();
  setText(byId("shift-label"), "Shift end (local)");
  exampleSelect.value = "";
  inputError.hidden = true;
  recordStatus.hidden = true;
  recordTools.hidden = !record;
  inputDialog.showModal();
  transcriptInput.focus();
  if (record) beginRecording();
}

for (const [index, example] of examples.entries()) {
  exampleSelect.add(new Option(example.label, String(index)));
}

exampleSelect.addEventListener("change", () => {
  const exampleMode = exampleSelect.value !== "";
  setText(byId("shift-label"), exampleMode ? "Shift end (UTC+09:00)" : "Shift end (local)");
  if (!exampleMode) return;
  transcriptInput.value = examples[Number(exampleSelect.value)].text;
  shiftInput.value = exampleReference;
  transcriptInput.focus();
});

byId("input-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (recording) return;
  const value = transcriptInput.value;
  const shiftValue = shiftInput.value;
  const reference = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(shiftValue)
    ? exampleSelect.value !== "" ? shiftValue + ":00+09:00" : localShiftEnd(shiftValue)
    : null;
  const transcriptError = !value.trim() ? "Enter a transcript to check."
    : value.length > 50_000 ? "Use a transcript of 50,000 characters or fewer." : "";
  if (transcriptError || !reference) {
    setText(inputError, transcriptError || "Enter a valid local shift end.");
    inputError.hidden = false;
    (transcriptError ? transcriptInput : shiftInput).focus();
    return;
  }
  cards = check(value, reference);
  transcript = value;
  shiftEnd = reference;
  exampleHandover = value.trim() === examples[Number.parseInt(exampleSelect.value, 10)]?.text.trim();
  clearInput();
  inputDialog.close();
  renderReview();
  switchView(false);
});

byId("answer-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitAnswer?.();
});
function clearInput(): void {
  stopRecording();
  transcriptInput.value = "";
  setText(interim, "");
}

inputDialog.addEventListener("cancel", clearInput);
answerDialog.addEventListener("cancel", () => {
  stopAnswerSpeech?.();
  stopAnswerSpeech = undefined;
});
for (const control of document.querySelectorAll<HTMLButtonElement>("[data-close]")) {
  control.addEventListener("click", () => {
    if (control.closest("dialog") === inputDialog) {
      clearInput();
      inputDialog.close();
    } else {
      closeAnswer();
    }
  });
}

recordStart.addEventListener("click", beginRecording);
recordStop.addEventListener("click", () => {
  recordStop.hidden = true;
  setText(recordStatus, "Finishing recording…");
  recording?.session?.stop();
  transcriptInput.focus();
});
byId("record").addEventListener("click", () => openInput(true));
byId("paste").addEventListener("click", () => openInput(false));
confirm.addEventListener("click", showNight);
back.addEventListener("click", () => switchView(false));
document.title = NAME;
setText(byId("brand"), NAME);
renderReview();
