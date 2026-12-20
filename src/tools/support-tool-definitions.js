const SUPPORT_TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "searchPolicy",
      description:
        "Search NexStore's versioned return and refund policy knowledge base using hybrid RAG. Returns policy sections with stable policyId citations (e.g. POL-RET-001).",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The policy question or topic (e.g. 'damaged item under 500 7 days', 'COD refund', 'non-returnable beauty').",
          },
          topK: {
            type: "number",
            description: "Number of policy chunks to retrieve (default: 3, max: 6).",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getUserOrders",
      description: "Retrieve recent orders placed by the currently authenticated customer.",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "Maximum number of orders to retrieve (default: 5).",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getOrderDetails",
      description:
        "Retrieve authoritative order status, delivery timestamp (deliveredAt), items, currency, coupon discount, and paid total for a specific order ID belonging to the signed-in user.",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "The unique order ID.",
          },
        },
        required: ["orderId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getPaymentByOrder",
      description:
        "Verify authoritative payment method, gateway, currency, and settlement status for a specific order ID.",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "The unique order ID.",
          },
        },
        required: ["orderId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getOrderReturns",
      description: "Check existing return or refund tickets for an order to avoid duplicate refund requests.",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "The unique order ID.",
          },
        },
        required: ["orderId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "submitRefundDecisionRequest",
      description:
        "Submit a refund evaluation request to Refund-Service's deterministic policy engine. Never pass monetary amounts, currency, or userId — backend code computes those authoritatively and enforces all thresholds (autonomous refund strictly < ₹500 and within 7 days of delivery; otherwise escalated to human review or denied).",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "The unique order ID to evaluate for return/refund.",
          },
          items: {
            type: "array",
            description: "Optional subset of items to return. Omit to evaluate the full order.",
            items: {
              type: "object",
              properties: {
                productId: { type: "string" },
                quantity: { type: "number" },
              },
              required: ["productId", "quantity"],
            },
          },
          reason: {
            type: "string",
            description: "Concise customer-reported reason for the return/refund.",
          },
          reasonCategory: {
            type: "string",
            enum: [
              "DAMAGED",
              "DEFECTIVE",
              "WRONG_ITEM",
              "MISSING_PARTS",
              "NOT_AS_DESCRIBED",
              "CHANGED_MIND",
              "OTHER",
            ],
            description: "Normalized claim category.",
          },
          damageClaim: {
            type: "string",
            description: "Optional concise description of reported damage/defect.",
          },
          citedPolicyIds: {
            type: "array",
            items: { type: "string" },
            description: "Policy IDs retrieved via searchPolicy that support this evaluation (e.g. ['POL-RET-001', 'POL-RET-003']).",
          },
          draftSummary: {
            type: "string",
            description: "Short structured summary for the human review queue if escalated.",
          },
        },
        required: ["orderId", "reason", "reasonCategory", "citedPolicyIds", "draftSummary"],
      },
    },
  },
];

module.exports = {
  SUPPORT_TOOL_DEFINITIONS,
};
