import { startDemoApp } from "./server.mjs";

const started = await startDemoApp({ port: Number(process.env.PORT ?? 4320) });
console.log(`demo app listening on ${started.base}`);
