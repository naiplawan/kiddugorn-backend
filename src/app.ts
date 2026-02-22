import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "./middleware/rate-limit";
import { sendError, ErrorCodes } from "./lib/utils";
import routes from "./routes";

export function createApp() {
  const app = express();

  // Security middleware
  app.use(helmet());

  // CORS configuration - allow multiple origins from env
  const allowedOrigins = process.env.CORS_ORIGIN?.split(",") ?? ["*"];
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) return callback(null, true);
        // Allow all if wildcard
        if (allowedOrigins.includes("*")) return callback(null, true);
        // Check if origin is in allowed list
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("Not allowed by CORS"));
        }
      },
      credentials: true,
    })
  );

  // Body parsing
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Global rate limiting
  app.use(rateLimit());

  // API routes
  app.use("/api", routes);

  // 404 handler
  app.use((_req, res) => {
    sendError(res, "NOT_FOUND" as string, 404);
  });

  // Error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("Unhandled error:", err);

    // Prisma errors
    if (err.message?.includes("Prisma")) {
      sendError(res, ErrorCodes.INTERNAL_ERROR, 500);
      return;
    }

    // JSON parsing errors
    if (err.message?.includes("JSON")) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, {
        message: "Invalid JSON in request body",
      });
      return;
    }

    sendError(res, ErrorCodes.INTERNAL_ERROR, 500);
  });

  return app;
}
