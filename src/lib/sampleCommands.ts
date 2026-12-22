// Edit menu › sample text commands, handled by the text tab in front.

export const SAMPLE_COMMAND = "kernest:sample-command";

/** 0 opens the picker; 1 and -1 go to the next and previous sample string. */
export function sendSampleCommand(step: 0 | 1 | -1) {
  window.dispatchEvent(new CustomEvent(SAMPLE_COMMAND, { detail: step }));
}
