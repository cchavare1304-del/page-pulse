import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

const urlSchema = z.object({
  url: z.string().url("A valid URL is required").refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "http:" || protocol === "https:";
    } catch {
      return false;
    }
  }, "Only HTTP and HTTPS URLs are supported"),
});

export function validateUrl(request: Request, response: Response, next: NextFunction): void {
  const input = request.method === "GET" ? request.query : request.body;
  const result = urlSchema.safeParse(input);
  if (!result.success) {
    response.status(400).json({
      error: "Invalid request",
      details: result.error.flatten().fieldErrors,
    });
    return;
  }

  request.body = result.data;
  next();
}