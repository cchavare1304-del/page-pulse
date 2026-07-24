import request from "supertest";
import { app } from "../app.js";

describe("audit API", () => {
  it("returns a request ID when rejecting an invalid audit URL", async () => {
    const response = await request(app).get("/api/audit").query({ url: "not-a-url" });

    expect(response.status).toBe(400);
    expect(response.headers["x-request-id"]).toBeDefined();
  });

  it("rejects a missing URL before fetching", async () => {
    const response = await request(app).get("/api/audit");

    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Invalid request");
  });
});