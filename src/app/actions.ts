// Page actions the palette lists before tools. A page registers what it can do.
export interface Action {
  id: string;
  label: string;
  hint?: string;
  aliases?: string[];
  run(): void | Promise<void>;
}
const actions = new Map<string, Action>();
export const register = (...a: Action[]) => a.forEach((x) => actions.set(x.id, x));
export const list = () => [...actions.values()];
