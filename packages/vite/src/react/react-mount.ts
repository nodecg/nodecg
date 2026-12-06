import type { Mount } from "../nodecg.ts";

export const reactMount: Mount = ({ importPath, elementId }) =>
	`import { createElement } from "react";
import { createRoot } from "react-dom/client";
import Page from ${JSON.stringify(importPath)};

const rootElement = document.getElementById(${JSON.stringify(elementId)});
createRoot(rootElement).render(createElement(Page));
`;
