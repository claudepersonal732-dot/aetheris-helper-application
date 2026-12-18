
const loginStatus = document.getElementById("login-status");
const loginButton = document.getElementById("discord-login");
const logoutButton = document.getElementById("discord-logout");

const RANK_PRICES = {
  Vortex: 350,
  Nimbus: 300,
  Solstice: 250
};

const RANK_PERKS = {
  Vortex: [
    "/craft", "/echest", "/hat", "/nickname",
    "/grindstone", "/smithingtable", "/tpauto",
    "/cartographytable", "/anvil", "/fly any world",
    "/repair", "/stonecutter", "Weekly Vortex Key"
  ],
  Nimbus: [
    "/craft", "/hat", "/nickname", "/anvil",
    "/repair", "/fly", "/fly any world",
    "/enderchest", "/grindstone", "/stonecutter",
    "Weekly Nimbus Key"
  ],
  Solstice: [
    "/craft", "/hat", "/fly", "/nickname",
    "/fly any world", "/echest", "/grindstone",
    "/anvil", "Weekly Solstice Key"
  ]
};

let appliedDiscount = null;

const rankSelect = document.getElementById("rank");
const rankPerks = document.getElementById("rank-perks");
const discountInput = document.getElementById("discount-code");
const applyDiscountButton = document.getElementById("apply-discount");
const discountStatus = document.getElementById("discount-status");

const originalPriceElement = document.getElementById("original-price");
const discountAmountElement = document.getElementById("discount-amount");
const finalPriceElement = document.getElementById("final-price");

const paymentForm = document.getElementById("payment-form");
const paymentStatus = document.getElementById("store-status");

function formatPHP(amount) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(Number(amount) || 0);
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.ok === false) {
    throw new Error(data.error || data.message || "Request failed.");
  }

  return data;
}

/* DISCORD LOGIN */

if (loginButton) {
  loginButton.addEventListener("click", () => {
    const next = window.location.pathname;
    window.location.href =
      `/auth/discord?next=${encodeURIComponent(next)}`;
  });
}

if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    try {
      await apiRequest("/auth/logout", {
        method: "POST"
      });
      window.location.reload();
    } catch (error) {
      alert(error.message);
    }
  });
}

async function refreshLoginStatus() {
  try {
    const data = await apiRequest("/auth/status");

    if (data.loggedIn) {
      loginStatus.textContent = `Logged in as ${data.user.username}`;
      loginButton.hidden = true;
      logoutButton.hidden = false;
    } else {
      loginStatus.textContent = "Not logged in";
      loginButton.hidden = false;
      logoutButton.hidden = true;
    }
  } catch {
    loginStatus.textContent = "Unable to check login status";
  }
}

/* RANK DISPLAY */

function updatePriceDisplay(original, discountPercent = 0) {
  const discount = original * discountPercent / 100;
  const finalPrice = original - discount;

  originalPriceElement.textContent = formatPHP(original);
  discountAmountElement.textContent = `-${formatPHP(discount)}`;
  finalPriceElement.textContent = formatPHP(finalPrice);
}

function updateRankDisplay() {
  const rank = rankSelect.value;
  const price = RANK_PRICES[rank] || 0;

  appliedDiscount = null;
  discountInput.value = "";
  discountStatus.textContent = "";

  rankPerks.innerHTML = "";

  if (RANK_PERKS[rank]) {
    const heading = document.createElement("h3");
    heading.textContent = `${rank} Perks`;

    const list = document.createElement("ul");

    RANK_PERKS[rank].forEach(perk => {
      const item = document.createElement("li");
      item.textContent = perk;
      list.appendChild(item);
    });

    rankPerks.append(heading, list);
  } else {
    rankPerks.textContent = "Select a rank to view its perks.";
  }

  updatePriceDisplay(price);
}

rankSelect.addEventListener("change", updateRankDisplay);

/* DISCOUNT CODE */

applyDiscountButton.addEventListener("click", async () => {
  const code = discountInput.value.trim();
  const rank = rankSelect.value;

  if (!rank || !RANK_PRICES[rank]) {
    discountStatus.textContent = "Please select a rank first.";
    return;
  }

  if (!code) {
    discountStatus.textContent = "Enter a discount code.";
    return;
  }

  applyDiscountButton.disabled = true;
  applyDiscountButton.textContent = "Checking...";

  try {
    const data = await apiRequest("/api/discount/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ code, rank })
    });

    appliedDiscount = {
      code: data.code,
      discountPercent: Number(data.discountPercent)
    };

    updatePriceDisplay(
      Number(data.originalAmount),
      appliedDiscount.discountPercent
    );

    discountStatus.textContent =
      `${data.discountPercent}% discount applied successfully!`;

  } catch (error) {
    appliedDiscount = null;
    updatePriceDisplay(RANK_PRICES[rank]);
    discountStatus.textContent = error.message;

  } finally {
    applyDiscountButton.disabled = false;
    applyDiscountButton.textContent = "Apply";
  }
});

/* PAYMENT SUBMISSION */

paymentForm.addEventListener("submit", async event => {
  event.preventDefault();

  const rank = rankSelect.value;

  if (!rank || !RANK_PRICES[rank]) {
    paymentStatus.textContent = "Please select a rank.";
    return;
  }

  const submitButton = document.getElementById("store-submit");

  submitButton.disabled = true;
  submitButton.textContent = "Submitting...";
  paymentStatus.textContent = "Submitting payment...";

  try {
    const formData = new FormData(paymentForm);

    if (appliedDiscount?.code) {
      formData.set("discount_code", appliedDiscount.code);
    } else {
      formData.delete("discount_code");
    }

    const data = await apiRequest("/api/payments", {
      method: "POST",
      body: formData
    });

    paymentStatus.textContent =
      data.message || "Payment submitted successfully!";

    paymentForm.reset();
    appliedDiscount = null;
    updateRankDisplay();

  } catch (error) {
    paymentStatus.textContent = error.message;

  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Submit Payment";
  }
});

/* TOP CUSTOMERS */

async function loadLeaderboard() {
  const container = document.getElementById("leaderboard");

  try {
    const data = await apiRequest("/api/leaderboard");
    container.innerHTML = "";

    if (!data.customers?.length) {
      container.textContent = "No customers yet.";
      return;
    }

    data.customers.forEach(customer => {
      const item = document.createElement("div");
      item.className = "leaderboard-item";

      const position = document.createElement("span");
      position.className = "leaderboard-position";
      position.textContent = `#${customer.position}`;

      const avatar = document.createElement("img");
      avatar.className = "customer-avatar";
      avatar.alt = "";
      avatar.src = customer.avatar || "/default-avatar.png";

      const username = document.createElement("span");
      username.className = "customer-name";
      username.textContent = customer.username || "Player";

      const amount = document.createElement("span");
      amount.className = "customer-amount";
      amount.textContent = formatPHP(
        customer.totalSpent ??
        customer.total_spent ??
        customer.total ??
        customer.amount ??
        0
      );

      item.append(position, avatar, username, amount);
      container.appendChild(item);
    });

  } catch (error) {
    container.textContent = "Unable to load Top Customers.";
    console.error("Leaderboard error:", error);
  }
}

/* RECENT PAYMENTS */

async function loadRecentPayments() {
  const container = document.getElementById("recent-payments");

  try {
    const data = await apiRequest("/api/recent-payments");
    container.innerHTML = "";

    if (!data.payments?.length) {
      container.textContent = "No recent payments yet.";
      return;
    }

    data.payments.forEach(payment => {
      const item = document.createElement("div");
      item.className = "recent-payment-item";

      const avatar = document.createElement("img");
      avatar.className = "customer-avatar";
      avatar.alt = "";
      avatar.src = payment.avatar || "/default-avatar.png";

      const details = document.createElement("div");
      details.className = "recent-payment-details";

      const username = document.createElement("strong");
      username.textContent = payment.username || "Player";

      const rank = document.createElement("span");
      rank.textContent = `${payment.rank || "Rank"} Rank Purchase`;

      details.append(username, rank);
      item.append(avatar, details);

      container.appendChild(item);
    });

  } catch (error) {
    container.textContent = "Unable to load Recent Payments.";
    console.error("Recent payments error:", error);
  }
}

/* INITIALIZE */

document.addEventListener("DOMContentLoaded", () => {
  refreshLoginStatus();
  updateRankDisplay();
  loadLeaderboard();
  loadRecentPayments();
});
