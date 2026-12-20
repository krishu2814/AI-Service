const express = require("express");
const AIController = require("../../controller/ai-controller");
const { AuthenticUser, OptionalAuth } = require("../../middleware/authentication");

const router = express.Router();
const aiController = new AIController();

// Diagnostics (public)
router.get("/ping", aiController.ping.bind(aiController));
router.get("/health", aiController.health.bind(aiController));
router.get("/metrics", aiController.metrics.bind(aiController));

// LLM direct chat (authenticated)
router.post("/chat/direct", AuthenticUser, aiController.directChat.bind(aiController));

// Tools endpoints (authenticated)
router.get("/tools", AuthenticUser, aiController.getTools.bind(aiController));
router.post("/tools/execute", AuthenticUser, aiController.executeTool.bind(aiController));

// Phase 4: Shopping Agent & Session Memory (public/guest supported)
router.post("/agent/chat", OptionalAuth, aiController.agentChat.bind(aiController));
router.get("/agent/sessions", AuthenticUser, aiController.getUserSessions.bind(aiController));
router.get("/agent/sessions/:sessionId", AuthenticUser, aiController.getSessionDetails.bind(aiController));
router.delete("/agent/sessions/:sessionId", AuthenticUser, aiController.deleteSession.bind(aiController));

// Phase 5: Policy-Grounded Support & Refund Agent
router.post("/support/chat", AuthenticUser, aiController.supportChat.bind(aiController));
router.get("/support/policy/search", OptionalAuth, aiController.searchPolicy.bind(aiController));
router.get("/support/audit-logs", AuthenticUser, aiController.getSupportAuditLogs.bind(aiController));

module.exports = router;
