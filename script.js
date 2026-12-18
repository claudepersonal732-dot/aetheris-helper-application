
"use strict";

/* ==========================================
   AETHERIS SMP - WEBSITE SCRIPT
========================================== */

/* RANK PRICES */

const RANK_PRICES = {
  Vortex: 350,
  Nimbus: 300,
  Solstice: 250
};

/* RANK PERKS */

const RANK_PERKS = {
  Vortex: [
    "/craft",
    "/echest",
    "/hat",
    "/nickname",
    "/grindstone",
    "/smithingtable",
    "/tpauto",
    "/cartographytable",
    "/anvil",
    "/fly any world",
    "/repair",
    "/stonecutter",
    "Weekly Vortex Key"
  ],

  Nimbus: [
    "/craft",
    "/hat",
    "/nickname",
    "/anvil",
    "/repair",
    "/fly",
    "/fly any world",
    "/enderchest",
    "/grindstone",
    "/stonecutter",
    "Weekly Nimbus Key"
  ],

  Solstice: [
    "/craft",
    "/hat",
    "/fly",
    "/nickname",
    "/fly any world",
    "/echest",
    "/grindstone",
    "/anvil",
    "Weekly Solstice Key"
  ]
};

/* GLOBAL STATE */

let appliedDiscount = null;
let isLoggedIn = false;

/* ==========================================
   DOM ELEMENTS
========================================== */

const applicationForm =
  document.getElementById("application");

const applicationButton =
  document.getElementById("submit");

const applicationStatus =
  document.getElementById("status");

const loginStatus =
  document.getElementById("login-status");

const loginButton =
  document.getElementById("discord-login");

const logoutButton =
  document.getElementById("discord-logout");

const rankSelect =
  document.getElementById("rank");

const rankPerks =
  document.getElementById("rank-perks");

const discountInput =
  document.getElementById("discount-code");

const applyDiscountButton =
  document.getElementById("apply-discount");

const discountStatus =
  document.getElementById("discount-status");

const originalPriceElement =
  document.getElementById("original-price");

const discountAmountElement =
  document.getElementById("discount-amount");

const finalPriceElement =
  document.getElementById("final-price");

const paymentForm =
  document.getElementById("payment-form");

const paymentStatus =
  document.getElementById("store-status");

const paymentSubmitButton =
  document.getElementById("store-submit");

/* ==========================================
   GENERAL FUNCTIONS
========================================== */

function formatPHP(amount) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(amount) || 0);
}

function setText(element, message) {
  if (element) {
    element.textContent = message;
  }
}

function setButtonLoading(button, loading, loadingText, normalText) {
  if (!button) return;

  button.disabled = loading;
  button.textContent = loading ? loadingText : normalText;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.ok === false) {
    throw new Error(
      data.error ||
      data.message ||
      `Request failed (${response.status}).`
    );
  }

  return data;
}

function getSelectedRank() {
  return rankSelect ? rankSelect.value : "";
}

function isValidRank(rank) {
  return Object.prototype.hasOwnProperty.call(
    RANK_PRICES,
    rank
  );
}

/* ==========================================
   DISCORD LOGIN
========================================== */

if (loginButton) {
  loginButton.addEventListener("click", () => {
    const next = window.location.pathname;

    window.location.href =
      `/auth/discord?next=${encodeURIComponent(next)}`;
  });
}

/* LOGOUT */

if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    setButtonLoading(
      logoutButton,
      true,
      "Logging out...",
      "Logout"
    );

    try {
      await apiRequest("/auth/logout", {
        method: "POST"
      });

      window.location.reload();

    } catch (error) {
      alert(error.message);

      setButtonLoading(
        logoutButton,
        false,
        "Logging out...",
        "Logout"
      );
    }
  });
}

/* CHECK LOGIN STATUS */

async function refreshLoginStatus() {
  try {
    const data = await apiRequest("/auth/status");

    isLoggedIn = Boolean(data.loggedIn);

    if (isLoggedIn) {
      setText(
        loginStatus,
        `Logged in as ${data.user.username}`
      );

      if (loginButton) {
        loginButton.hidden = true;
      }

      if (logoutButton) {
        logoutButton.hidden = false;
      }

    } else {
      setText(loginStatus, "Not logged in");

      if (loginButton) {
        loginButton.hidden = false;
      }

      if (logoutButton) {
        logoutButton.hidden = true;
      }
    }

  } catch (error) {
    isLoggedIn = false;

    setText(
      loginStatus,
      "Unable to check login status"
    );

    console.error("Login status error:", error);
  }
}

/* ==========================================
   HELPER APPLICATION
========================================== */

if (applicationForm) {
  applicationForm.addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!applicationForm.reportValidity()) {
        return;
      }

      setButtonLoading(
        applicationButton,
        true,
        "Submitting...",
        "Submit Application"
      );

      setText(
        applicationStatus,
        "Submitting your application..."
      );

      try {
        const formData = new FormData(applicationForm);

        const data = await apiRequest(
          "/api/application",
          {
            method: "POST",
            body: formData
          }
        );

        setText(
          applicationStatus,
          data.message ||
          "Application submitted successfully!"
        );

        applicationForm.reset();

      } catch (error) {
        setText(
          applicationStatus,
          error.message
        );

        console.error(
          "Application submission error:",
          error
        );

      } finally {
        setButtonLoading(
          applicationButton,
          false,
          "Submitting...",
          "Submit Application"
        );
      }
    }
  );
}

/* ==========================================
   RANK DISPLAY
========================================== */

function updatePriceDisplay(
  original,
  discountPercent = 0
) {
  const safeOriginal = Number(original) || 0;

  const safePercent = Math.min(
    100,
    Math.max(0, Number(discountPercent) || 0)
  );

  const discount =
    safeOriginal * (safePercent / 100);

  const finalPrice =
    safeOriginal - discount;

  setText(
    originalPriceElement,
    formatPHP(safeOriginal)
  );

  setText(
    discountAmountElement,
    `-${formatPHP(discount)}`
  );

  setText(
    finalPriceElement,
    formatPHP(finalPrice)
  );
}

/* UPDATE PERKS */

function updateRankPerks(rank) {
  if (!rankPerks) return;

  rankPerks.replaceChildren();

  if (!isValidRank(rank)) {
    rankPerks.textContent =
      "Select a rank to view its perks.";

    return;
  }

  const heading = document.createElement("h3");

  heading.textContent = `${rank} Perks`;

  const list = document.createElement("ul");

  RANK_PERKS[rank].forEach(perk => {
    const item = document.createElement("li");

    item.textContent = perk;

    list.appendChild(item);
  });

  rankPerks.append(heading, list);
}

/* UPDATE SELECTED RANK */

function updateRankDisplay() {
  const rank = getSelectedRank();

  const price = RANK_PRICES[rank] || 0;

  appliedDiscount = null;

  setText(discountStatus, "");

  if (discountInput) {
    discountInput.value = "";
  }

  updateRankPerks(rank);

  updatePriceDisplay(price, 0);
}

if (rankSelect) {
  rankSelect.addEventListener(
    "change",
    updateRankDisplay
  );
}

/* ==========================================
   DISCOUNT CODE
========================================== */

if (applyDiscountButton) {
  applyDiscountButton.addEventListener(
    "click",
    async () => {
      const code = discountInput
        ? discountInput.value.trim()
        : "";

      const rank = getSelectedRank();

      if (!isValidRank(rank)) {
        setText(
          discountStatus,
          "Please select a rank first."
        );

        return;
      }

      if (!code) {
        setText(
          discountStatus,
          "Enter a discount code."
        );

        return;
      }

      setButtonLoading(
        applyDiscountButton,
        true,
        "Checking...",
        "Apply"
      );

      appliedDiscount = null;

      try {
        const data = await apiRequest(
          "/api/discount/validate",
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json"
            },

            body: JSON.stringify({
              code,
              rank
            })
          }
        );

        const discountPercent =
          Number(data.discountPercent);

        const originalAmount =
          Number(data.originalAmount);

        if (
          !data.code ||
          !Number.isFinite(discountPercent) ||
          !Number.isFinite(originalAmount)
        ) {
          throw new Error(
            "Invalid discount response."
          );
        }

        appliedDiscount = {
          code: data.code,
          discountPercent
        };

        updatePriceDisplay(
          originalAmount,
          discountPercent
        );

        setText(
          discountStatus,
          `${discountPercent}% discount applied successfully!`
        );

      } catch (error) {
        appliedDiscount = null;

        updatePriceDisplay(
          RANK_PRICES[rank],
          0
        );

        setText(
          discountStatus,
          error.message
        );

        console.error(
          "Discount validation error:",
          error
        );

      } finally {
        setButtonLoading(
          applyDiscountButton,
          false,
          "Checking...",
          "Apply"
        );
      }
    }
  );
}

/* REMOVE APPLIED DISCOUNT IF CODE CHANGES */

if (discountInput) {
  discountInput.addEventListener("input", () => {
    if (!appliedDiscount) return;

    appliedDiscount = null;

    const rank = getSelectedRank();

    updatePriceDisplay(
      RANK_PRICES[rank] || 0,
      0
    );

    setText(
      discountStatus,
      "Discount removed. Apply the code again."
    );
  });
}

/* ==========================================
   PAYMENT SUBMISSION
========================================== */

if (paymentForm) {
  paymentForm.addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!paymentForm.reportValidity()) {
        return;
      }

      const rank = getSelectedRank();

      if (!isValidRank(rank)) {
        setText(
          paymentStatus,
          "Please select a valid rank."
        );

        return;
      }

      const formData = new FormData(paymentForm);

      formData.set("rank", rank);

      if (appliedDiscount && appliedDiscount.code) {
        formData.set(
          "discount_code",
          appliedDiscount.code
        );
      } else {
        formData.delete("discount_code");
      }

      setButtonLoading(
        paymentSubmitButton,
        true,
        "Submitting...",
        "Submit Payment"
      );

      setText(
        paymentStatus,
        "Submitting payment..."
      );

      try {
        const data = await apiRequest(
          "/api/payments",
          {
            method: "POST",
            body: formData
          }
        );

        setText(
          paymentStatus,
          data.message ||
          "Payment submitted! Please wait for staff verification."
        );

        paymentForm.reset();

        appliedDiscount = null;

        updateRankDisplay();

        await Promise.allSettled([
          loadLeaderboard(),
          loadRecentPayments()
        ]);

      } catch (error) {
        setText(
          paymentStatus,
          error.message
        );

        console.error(
          "Payment submission error:",
          error
        );

      } finally {
        setButtonLoading(
          paymentSubmitButton,
          false,
          "Submitting...",
          "Submit Payment"
        );
      }
    }
  );
}

/* ==========================================
   TOP CUSTOMERS
========================================== */

async function loadLeaderboard() {
  const container =
    document.getElementById("leaderboard");

  if (!container) return;

  container.textContent =
    "Loading Top Customers...";

  try {
    const data = await apiRequest(
      "/api/leaderboard"
    );

    container.replaceChildren();

    const customers = data.customers || [];

    if (customers.length === 0) {
      container.textContent =
        "No customers yet.";

      return;
    }

    customers.forEach(customer => {
      const item = document.createElement("div");

      item.className = "leaderboard-item";

      const position = document.createElement("span");

      position.className = "leaderboard-position";

      position.textContent =
        `#${customer.position}`;

      const avatar = document.createElement("img");

      avatar.className = "customer-avatar";

      avatar.alt = "";

      avatar.loading = "lazy";

      avatar.src =
        customer.avatar || "/default-avatar.png";

      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = "/default-avatar.png";
      };

      const username = document.createElement("span");

      username.className = "customer-name";

      username.textContent =
        customer.username || "Player";

      const amount = document.createElement("span");

      amount.className = "customer-amount";

      amount.textContent = formatPHP(
        customer.totalSpent ??
        customer.total_spent ??
        customer.total ??
        customer.amount ??
        0
      );

      item.append(
        position,
        avatar,
        username,
        amount
      );

      container.appendChild(item);
    });

  } catch (error) {
    container.textContent =
      "Unable to load Top Customers.";

    console.error(
      "Leaderboard error:",
      error
    );
  }
}

/* ==========================================
   RECENT PAYMENTS
========================================== */

async function loadRecentPayments() {
  const container =
    document.getElementById("recent-payments");

  if (!container) return;

  container.textContent =
    "Loading Recent Payments...";

  try {
    const data = await apiRequest(
      "/api/recent-payments"
    );

    container.replaceChildren();

    const payments = data.payments || [];

    if (payments.length === 0) {
      container.textContent =
        "No recent payments yet.";

      return;
    }

    payments.forEach(payment => {
      const item = document.createElement("div");

      item.className = "recent-payment-item";

      const avatar = document.createElement("img");

      avatar.className = "customer-avatar";

      avatar.alt = "";

      avatar.loading = "lazy";

      avatar.src =
        payment.avatar || "/default-avatar.png";

      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = "/default-avatar.png";
      };

      const details = document.createElement("div");

      details.className =
        "recent-payment-details";

      const username = document.createElement("strong");

      username.textContent =
        payment.username || "Player";

      const rank = document.createElement("span");

      rank.textContent =
        `${payment.rank || "Rank"} Rank Purchase`;

      details.append(
        username,
        rank
      );

      item.append(
        avatar,
        details
      );

      container.appendChild(item);
    });

  } catch (error) {
    container.textContent =
      "Unable to load Recent Payments.";

    console.error(
      "Recent payments error:",
      error
    );
  }
}

/* ==========================================
   INITIALIZE WEBSITE
========================================== */

document.addEventListener(
  "DOMContentLoaded",
  async () => {
    await refreshLoginStatus();

    updateRankDisplay();

    await Promise.allSettled([
      loadLeaderboard(),
      loadRecentPayments()
    ]);

    console.log(
      "AETHERIS SMP website script initialized."
    );
  }
);
