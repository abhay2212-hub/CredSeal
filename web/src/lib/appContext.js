import { createContext } from "react";
// Lives in its own module so hot-reloading chain.js never creates a second, empty context.
export const Ctx = createContext(null);
