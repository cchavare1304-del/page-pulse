import "dotenv/config";
import { app } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);

app.listen(Number.isFinite(port) ? port : 3000, () => {
	console.log(`Page Pulse listening on port ${Number.isFinite(port) ? port : 3000}`);
});
