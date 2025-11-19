import { Router } from "express";
import { scoringRules } from "./rules.js";

export const scoringRouter = Router();

scoringRouter.get("/rules", (_req, res) => {
  res.json(scoringRules);
});
