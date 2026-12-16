// One confirmation dialog for the whole app (SMO-526), in place of the Windows and
// browser boxes: `if (!(await askUser({ … }))) return;`

export interface Question {
  title: string;
  message: string;
  /** The button that goes ahead; say what it does, such as "Remove". */
  okLabel: string;
  /** The action throws something away. */
  danger?: boolean;
}

type Ask = (question: Question, answer: (ok: boolean) => void) => void;

let host: Ask | null = null;

export function setConfirmHost(ask: Ask | null): void {
  host = ask;
}

export function askUser(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    if (host) host(question, resolve);
    else resolve(window.confirm(question.message));
  });
}
