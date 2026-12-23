// One confirmation dialog for the whole app (SMO-526), in place of the Windows and
// browser boxes: `if (!(await askUser({ … }))) return;`

export interface Question {
  title: string;
  message: string;
  /** The button that goes ahead; say what it does, such as "Remove". */
  okLabel: string;
  /** The other button, when "Cancel" doesn't say what it does. */
  cancelLabel?: string;
  /** The action throws something away. */
  danger?: boolean;
  /** Choices shown as tick boxes; `askChoices` returns what was ticked. */
  choices?: { id: string; label: string; checked: boolean }[];
  /** Only one choice can be ticked: the choices are radio buttons. */
  single?: boolean;
}

type Ask = (question: Question, answer: (ok: boolean, chosen: Record<string, boolean>) => void) => void;

let host: Ask | null = null;

export function setConfirmHost(ask: Ask | null): void {
  host = ask;
}

export function askUser(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    if (host) host(question, (ok) => resolve(ok));
    else resolve(window.confirm(question.message));
  });
}

/** Like `askUser`, with tick boxes: what was ticked, or null when the answer is no. */
export function askChoices(question: Question): Promise<Record<string, boolean> | null> {
  return new Promise((resolve) => {
    const initial = Object.fromEntries((question.choices ?? []).map((c) => [c.id, c.checked]));
    if (host) host(question, (ok, chosen) => resolve(ok ? chosen : null));
    else resolve(window.confirm(question.message) ? initial : null);
  });
}
