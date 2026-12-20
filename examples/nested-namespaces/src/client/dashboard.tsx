import { loadNamespace } from "@nodecg/browser";
import { StrictMode, useState } from "react";

import { showManifest } from "../shared/manifest.ts";
import { render } from "./store.tsx";

const root = await loadNamespace(showManifest);
const { pages, ticker } = root.children;

function Dashboard() {
	const [message, setMessage] = useState("");
	return (
		<>
			<h1>Nested namespaces dashboard</h1>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (message !== "") {
						setMessage("");
						void ticker.rpc.post.call(message);
					}
				}}
			>
				<input
					value={message}
					onChange={(event) => setMessage(event.target.value)}
					placeholder="Ticker message"
				/>
				<button type="submit">Post</button>
			</form>
			<iframe src={ticker.page.dashboard.ticker.url} title="Ticker" />
			<iframe src={pages.page.dashboard.panel.url} title="Panel" />
			<iframe src={pages.page.graphics.banner.url} title="Banner" />
		</>
	);
}

render(
	<StrictMode>
		<Dashboard />
	</StrictMode>,
);
