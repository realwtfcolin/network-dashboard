// V1.5.23: a tiny shared "go to this view" hook. App registers its setView; views call goTo (like Admin > History does through a prop).
let go: ((view: string) => void) | null = null;
export const registerNav = (f: ((view: string) => void) | null) => { go = f; };
export const goTo = (view: string) => { if (go) go(view); };
