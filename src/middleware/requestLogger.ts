import { pinoHttp } from "pino-http";
import { randomUUID } from "node:crypto";

export const requestLogger = pinoHttp({
  genReqId: (request, response) => {
    const requestId = request.headers["x-request-id"];
    const id = typeof requestId === "string" && requestId.length > 0 ? requestId : randomUUID();
    response.setHeader("X-Request-ID", id);
    return id;
  },
});

export const requestLoggerMiddleware = requestLogger;
export const logger = requestLogger.logger;