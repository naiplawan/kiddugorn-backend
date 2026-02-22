import { Router } from "express";
import eventsRouter from "./events";
import votesRouter from "./votes";
import authRouter from "./auth";
import subscriptionRouter from "./subscription";

const router = Router();

// Health check
router.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Mount routes
router.use("/events", eventsRouter);
router.use("/votes", votesRouter);
router.use("/auth", authRouter);
router.use("/subscription", subscriptionRouter);

export default router;
