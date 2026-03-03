import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 8080);
const { app } = buildApp();

app.listen(port, () => {
  process.stdout.write(`Server listening on ${port}\n`);
});
