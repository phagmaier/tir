const found = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;

export const shown = (selector: string) => `${found(selector)}?.hidden === false`;

export const hidden = (selector: string) => `${found(selector)}?.hidden === true`;

export const opened = (selector: string) => `${found(selector)}?.open === true`;
