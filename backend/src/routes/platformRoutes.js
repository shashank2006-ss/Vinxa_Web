import { Router } from "express";
import {
  getPlatformCapabilitiesHandler,
  zoomWebhookHandler,
} from "../controllers/platformController.js";

const router = Router();

router.get("/capabilities", getPlatformCapabilitiesHandler);
router.post("/zoom/webhook", zoomWebhookHandler);

export default router;
