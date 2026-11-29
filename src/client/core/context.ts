import { createContext, useContext } from "react";
export { can } from "../../shared/permissions";

export const AppContext = createContext<any>(null);
export const useApp = () => useContext(AppContext);
