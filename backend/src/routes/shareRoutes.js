import { Router } from "express";
import { getSharedMeetingHandler } from "../controllers/shareController.js";

const router = Router();

router.get("/:token", getSharedMeetingHandler);

export default router;
