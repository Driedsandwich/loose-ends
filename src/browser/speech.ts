type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionConstructor = {
  new(): Recognition;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
};
type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};
type Callbacks = {
  result: (final: string, interim: string) => void;
  status: (message: string, unavailable?: boolean) => void;
  end: () => void;
};

const lang = "en-US";

export const unavailableMessage = "On-device speech recognition is unavailable in this browser. You can paste or type the handover below.";

export async function startSpeech(signal: AbortSignal, callbacks: Callbacks): Promise<Recognition | null> {
  const browser = window as SpeechWindow;
  const SpeechRecognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!SpeechRecognition || typeof SpeechRecognition.available !== "function") {
    callbacks.status(unavailableMessage, true);
    return null;
  }

  let recognition: Recognition;
  try {
    recognition = new SpeechRecognition();
    if (!("processLocally" in recognition) ||
        await SpeechRecognition.available({ langs: [lang], processLocally: true }) !== "available") {
      if (!signal.aborted) callbacks.status(unavailableMessage, true);
      return null;
    }
    if (signal.aborted) return null;

    recognition.lang = lang;
    recognition.processLocally = true;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (signal.aborted) return;
      const final: string[] = [];
      const interim: string[] = [];
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        (result.isFinal ? final : interim).push(result[0].transcript);
      }
      callbacks.result(final.join(" ").trim(), interim.join(" ").trim());
    };
    recognition.onerror = ({ error }) => {
      if (signal.aborted) return;
      callbacks.status(error === "no-speech"
        ? "No speech was heard. Try again or type the text."
        : "The microphone or on-device recognizer could not start. You can paste or type the text.");
    };
    const abort = () => recognition.abort();
    recognition.onend = () => {
      signal.removeEventListener("abort", abort);
      if (!signal.aborted) callbacks.end();
    };
    recognition.start();
    signal.addEventListener("abort", abort, { once: true });
    return recognition;
  } catch {
    if (!signal.aborted) callbacks.status(unavailableMessage, true);
    return null;
  }
}

export type { Recognition };
