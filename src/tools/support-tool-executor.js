const axios = require("axios");
const crypto = require("crypto");
const {
  ORDER_SERVICE_URL,
  PAYMENT_SERVICE_URL,
  REFUND_SERVICE_URL,
} = require("../config/serverConfig");
const { getCorrelationId } = require("../middleware/correlation-middleware");
const { sanitizeTextField } = require("../utils/pii-redactor");

class SupportToolExecutor {
  constructor({ policyRAG, httpClient = axios, timeout = 5000 } = {}) {
    this.policyRAG = policyRAG;
    this.httpClient = httpClient;
    this.timeout = timeout;
  }

  _getHeaders(token, correlationId = null, extra = {}) {
    const corrId = correlationId || getCorrelationId() || `corr-${Date.now()}`;
    const headers = {
      "Content-Type": "application/json",
      "x-correlation-id": corrId,
      ...extra,
    };
    if (token) {
      headers.Authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
    }
    return headers;
  }

  async searchPolicy(args = {}, state = {}) {
    const query = sanitizeTextField(args.query || "", 300);
    const topK = Math.min(6, Math.max(1, Number(args.topK) || 3));
    const matches = await this.policyRAG.searchAsync(query, { topK });

    // Record retrieved chunks for deterministic citation verification in this turn
    if (Array.isArray(state.retrievedChunks)) {
      const seen = new Set(state.retrievedChunks.map((c) => c.policyId));
      for (const m of matches) {
        if (!seen.has(m.policyId)) {
          state.retrievedChunks.push(m);
          seen.add(m.policyId);
        }
      }
    }

    return {
      success: true,
      status: "SUCCESS",
      policyVersion: this.policyRAG.version,
      count: matches.length,
      policies: matches.map((m) => ({
        policyId: m.policyId,
        section: m.section,
        title: m.title,
        version: m.version,
        score: m.score,
        excerpt: m.excerpt,
        content: m.content,
      })),
    };
  }

  async getUserOrders(args = {}, context = {}) {
    if (!context.token) {
      return { success: false, status: "UNAUTHORIZED", error: "Authentication required." };
    }
    try {
      const response = await this.httpClient.get(`${ORDER_SERVICE_URL}/api/v1`, {
        headers: this._getHeaders(context.token, context.correlationId),
        timeout: this.timeout,
      });
      const orders = response.data?.data || [];
      const limit = Math.min(20, Math.max(1, Number(args.limit) || 5));
      return {
        success: true,
        status: "SUCCESS",
        count: orders.length,
        orders: orders.slice(0, limit).map((o) => ({
          orderId: o._id || o.id,
          orderNumber: o.orderNumber,
          orderStatus: o.orderStatus,
          paymentStatus: o.paymentStatus,
          totalAmount: o.totalAmount,
          currency: o.currency || "INR",
          deliveredAt: o.deliveredAt || null,
          itemCount: o.items?.length || 0,
          createdAt: o.createdAt,
        })),
      };
    } catch (error) {
      return {
        success: false,
        status: error.response?.status === 401 ? "UNAUTHORIZED" : "SERVICE_UNAVAILABLE",
        error: error.response?.data?.message || "Order history lookup failed.",
      };
    }
  }

  async getOrderDetails(args = {}, context = {}) {
    if (!context.token) {
      return { success: false, status: "UNAUTHORIZED", error: "Authentication required." };
    }
    if (!args.orderId) {
      return { success: false, status: "INVALID_ARGS", error: "orderId is required." };
    }
    try {
      const response = await this.httpClient.get(
        `${ORDER_SERVICE_URL}/api/v1/${encodeURIComponent(args.orderId)}`,
        {
          headers: this._getHeaders(context.token, context.correlationId),
          timeout: this.timeout,
        }
      );
      const order = response.data?.data;
      if (!order) {
        return { success: false, status: "NOT_FOUND", error: "Order not found." };
      }
      return {
        success: true,
        status: "SUCCESS",
        order: {
          orderId: order._id || order.id,
          orderNumber: order.orderNumber,
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          originalAmount: order.originalAmount,
          discountAmount: order.discountAmount || 0,
          couponCode: order.couponCode || null,
          totalAmount: order.totalAmount,
          refundedAmount: order.refundedAmount || 0,
          currency: order.currency || "INR",
          deliveredAt: order.deliveredAt || null,
          items: order.items || [],
          createdAt: order.createdAt,
        },
      };
    } catch (error) {
      const code = error.response?.status;
      return {
        success: false,
        status: code === 403 ? "FORBIDDEN" : code === 404 ? "NOT_FOUND" : code === 401 ? "UNAUTHORIZED" : "SERVICE_UNAVAILABLE",
        error: error.response?.data?.message || "Order lookup failed.",
      };
    }
  }

  async getPaymentByOrder(args = {}, context = {}) {
    if (!context.token) {
      return { success: false, status: "UNAUTHORIZED", error: "Authentication required." };
    }
    if (!args.orderId) {
      return { success: false, status: "INVALID_ARGS", error: "orderId is required." };
    }
    try {
      const response = await this.httpClient.get(
        `${PAYMENT_SERVICE_URL}/api/v1/order/${encodeURIComponent(args.orderId)}`,
        {
          headers: this._getHeaders(context.token, context.correlationId),
          timeout: this.timeout,
        }
      );
      const p = response.data?.data;
      if (!p) {
        return { success: false, status: "NOT_FOUND", error: "Payment record not found." };
      }
      return {
        success: true,
        status: "SUCCESS",
        payment: {
          paymentId: p._id || p.id,
          orderId: p.orderId,
          status: p.status,
          amount: p.amount,
          refundedAmount: p.refundedAmount || 0,
          currency: p.currency || "INR",
          paymentMethod: p.paymentMethod,
          gateway: p.gateway,
          transactionId: p.transactionId,
        },
      };
    } catch (error) {
      const code = error.response?.status;
      return {
        success: false,
        status: code === 403 ? "FORBIDDEN" : code === 404 ? "NOT_FOUND" : "SERVICE_UNAVAILABLE",
        error: error.response?.data?.message || "Payment lookup failed.",
      };
    }
  }

  async getOrderReturns(args = {}, context = {}) {
    if (!context.token) {
      return { success: false, status: "UNAUTHORIZED", error: "Authentication required." };
    }
    if (!args.orderId) {
      return { success: false, status: "INVALID_ARGS", error: "orderId is required." };
    }
    try {
      const response = await this.httpClient.get(
        `${REFUND_SERVICE_URL}/api/v1/order/${encodeURIComponent(args.orderId)}`,
        {
          headers: this._getHeaders(context.token, context.correlationId),
          timeout: this.timeout,
        }
      );
      const returns = response.data?.data || [];
      return {
        success: true,
        status: "SUCCESS",
        count: returns.length,
        returns: returns.map((r) => ({
          returnId: r._id || r.id,
          status: r.status,
          decisionMode: r.decisionMode,
          originalAmount: r.originalAmount,
          refundAmount: r.refundAmount,
          currency: r.currency || "INR",
          reasonCategory: r.reasonCategory,
          items: r.items || [],
          createdAt: r.createdAt,
        })),
      };
    } catch (error) {
      const code = error.response?.status;
      return {
        success: false,
        status: code === 403 ? "FORBIDDEN" : "SERVICE_UNAVAILABLE",
        error: error.response?.data?.message || "Return history lookup failed.",
      };
    }
  }

  async submitRefundDecisionRequest(args = {}, context = {}, state = {}) {
    if (!context.token) {
      return { success: false, status: "UNAUTHORIZED", error: "Authentication required." };
    }
    if (!args.orderId || !args.reason) {
      return { success: false, status: "INVALID_ARGS", error: "orderId and reason are required." };
    }

    // Verify all LLM-cited policy IDs against actually retrieved chunks in this turn
    const verification = this.policyRAG.verifyCitations(
      args.citedPolicyIds || [],
      state.retrievedChunks || []
    );

    if (Array.isArray(state.strippedInvalidIds)) {
      state.strippedInvalidIds.push(...verification.strippedInvalidIds);
    }
    if (Array.isArray(state.verifiedCitations)) {
      const seen = new Set(state.verifiedCitations.map((c) => c.policyId));
      for (const c of verification.validCitations) {
        if (!seen.has(c.policyId)) {
          state.verifiedCitations.push(c);
          seen.add(c.policyId);
        }
      }
    }

    // Explicitly sanitize items — drop any price/amount/currency/userId fields LLM might pass
    const safeItems = Array.isArray(args.items)
      ? args.items
          .filter((i) => i && i.productId && Number(i.quantity) >= 1)
          .map((i) => ({ productId: String(i.productId), quantity: Math.floor(Number(i.quantity)) }))
      : undefined;

    const itemSig = safeItems
      ? safeItems
          .map((i) => `${i.productId}:${i.quantity}`)
          .sort()
          .join(",")
      : "full";
    const idempotencyKey = `sup_${crypto
      .createHash("sha256")
      .update(`${context.sessionId || "s"}|${args.orderId}|${itemSig}`)
      .digest("hex")
      .slice(0, 24)}`;

    const safeBody = {
      orderId: String(args.orderId),
      ...(safeItems && safeItems.length > 0 ? { items: safeItems } : {}),
      reason: sanitizeTextField(args.reason, 500),
      reasonCategory: sanitizeTextField(args.reasonCategory || "OTHER", 40).toUpperCase(),
      aiSummary: {
        draftSummary: sanitizeTextField(args.draftSummary || args.reason, 1200),
        damageClaim: sanitizeTextField(args.damageClaim || "", 400),
        model: context.model || "",
        sessionId: context.sessionId || "",
      },
      policyCitations: verification.validCitations,
      sessionId: context.sessionId || null,
      idempotencyKey,
      correlationId: context.correlationId || null,
    };

    try {
      const response = await this.httpClient.post(
        `${REFUND_SERVICE_URL}/api/v1/agent-evaluate`,
        safeBody,
        {
          headers: this._getHeaders(context.token, context.correlationId, {
            "idempotency-key": idempotencyKey,
          }),
          timeout: 8000,
        }
      );

      const data = response.data?.data || {};
      state.lastRefundEvaluation = data;

      return {
        success: true,
        status: "SUCCESS",
        decision: data.decision,
        idempotentReplay: Boolean(data.idempotentReplay),
        returnId: data.returnRecord?._id || data.returnRecord?.id || null,
        computedAmount: data.returnRecord?.originalAmount ?? data.verdict?.computedAmount ?? null,
        currency: data.returnRecord?.currency || data.verdict?.currency || "INR",
        refundTransactionId: data.returnRecord?.refundTransactionId || null,
        reasonCode: data.verdict?.reasonCode || data.returnRecord?.policyDecision?.reasonCode || null,
        summary: data.verdict?.summary || data.returnRecord?.policyDecision?.summary || "",
        ruleEvaluations: data.verdict?.ruleEvaluations || data.returnRecord?.policyDecision?.ruleEvaluations || [],
        verifiedCitations: verification.validCitations,
        strippedInvalidCitations: verification.strippedInvalidIds,
      };
    } catch (error) {
      const code = error.response?.status;
      return {
        success: false,
        status:
          code === 403
            ? "FORBIDDEN"
            : code === 404
              ? "NOT_FOUND"
              : code === 409
                ? "CONFLICT"
                : "SERVICE_UNAVAILABLE",
        error: error.response?.data?.message || error.message || "Refund evaluation failed.",
        verifiedCitations: verification.validCitations,
        strippedInvalidCitations: verification.strippedInvalidIds,
      };
    }
  }

  async execute(toolName, args = {}, context = {}, state = {}) {
    switch (toolName) {
      case "searchPolicy":
        return await this.searchPolicy(args, state);
      case "getUserOrders":
        return await this.getUserOrders(args, context);
      case "getOrderDetails":
        return await this.getOrderDetails(args, context);
      case "getPaymentByOrder":
        return await this.getPaymentByOrder(args, context);
      case "getOrderReturns":
        return await this.getOrderReturns(args, context);
      case "submitRefundDecisionRequest":
        return await this.submitRefundDecisionRequest(args, context, state);
      default:
        return { success: false, status: "UNKNOWN_TOOL", error: `Unknown support tool: ${toolName}` };
    }
  }
}

module.exports = SupportToolExecutor;
