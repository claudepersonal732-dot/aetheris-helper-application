
const API = "";

const RANK_PRICES = {
  Vortex: 350,
  Nimbus: 300,
  Solstice: 250
};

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
    "/fly - any world",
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
    "/fly - any world",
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
    "/fly - any world",
    "/echest",
    "/grindstone",
    "/anvil",
    "Weekly Solstice Key"
  ]
};

let appliedDiscount = null;

async function apiRequest(url, options = {}) {
  const response = await fetch(`${API}${url}`, {
    credentials: "include",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || data.message || "Something went wrong.");
  }

  return data;
}

function setStatus(element, message, success = false) {
  if (!element) return;

  element.textContent = message;
  element.style.color = success ? "#55e69b" : "#ff7777";
}

function validateMinecraftIGN(ign) {
  return /^[A-Za-z0-9._]{1,16}$/.test(ign);
}

function formatPHP(amount) {
  return "₱" + Number(amount || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = String(text);
  }

  return element;
}

/* =========================
   DISCORD LOGIN
========================= */

async function refreshLoginStatus() {
  const loginStatus = document.getElementById("login-status");
  const loginButton = document.getElementById("discord-login");
  const logoutButton = document.getElementById("discord-logout");

  if (!loginStatus || !loginButton || !logoutButton) return;

  try {
    const data = await apiRequest("/api/me");

    if (data.user) {
      loginStatus.textContent =
        `Logged in as ${data.user.username || data.user.global_name || "Discord user"}`;

      loginButton.hidden = true;
      logoutButton.hidden = false;
    } else {
      loginStatus.textContent = "Please login with Discord.";
      loginButton.hidden = false;
      logoutButton.hidden = true;
    }
  } catch (error) {
    loginStatus.textContent = "Unable to check Discord login.";
    loginButton.hidden = false;
    logoutButton.hidden = true;
  }
}

function setupDiscordLogin() {
  const loginButton = document.getElementById("discord-login");
  const logoutButton = document.getElementById("discord-logout");

  if (loginButton) {
    loginButton.addEventListener("click", () => {
      const currentPage = window.location.pathname;

      sessionStorage.setItem("aetheris_return_page", currentPage);

      window.location.href =
        `/auth/discord?next=${encodeURIComponent(currentPage)}`;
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
}

/* =========================
   HELPER APPLICATION
========================= */

function setupApplication() {
  const form = document.getElementById("application");
  const submitButton = document.getElementById("submit");
  const statusText = document.getElementById("status");

  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const values = Object.fromEntries(formData.entries());

    if (!validateMinecraftIGN(values.ign || "")) {
      setStatus(
        statusText,
        "Invalid Minecraft username. Use letters, numbers, dots, or underscores."
      );
      return;
    }

    if (!["Java", "Bedrock"].includes(values.edition)) {
      setStatus(statusText, "Please select Java or Bedrock Edition.");
      return;
    }

    const login = await apiRequest("/api/me").catch(() => null);

    if (!login || !login.user) {
      setStatus(statusText, "Please login with Discord first.");
      return;
    }

    try {
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = "Submitting...";
      }

      await apiRequest("/api/apply", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(values)
      });

      setStatus(
        statusText,
        "Application submitted successfully! Please wait for staff review.",
        true
      );

      form.reset();
    } catch (error) {
      setStatus(statusText, error.message);
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = "Submit Application";
      }
    }
  });
}

/* =========================
   RANK PERKS AND PRICES
========================= */

function updateRankDisplay() {
  const rankSelect = document.getElementById("rank");
  const perksContainer = document.getElementById("rank-perks");

  if (!rankSelect || !perksContainer) return;

  const rank = rankSelect.value;

  perksContainer.replaceChildren();

  const heading = createElement("h3", "", "Rank Perks");
  perksContainer.appendChild(heading);

  if (!RANK_PERKS[rank]) {
    perksContainer.appendChild(
      createElement("p", "", "Select a rank to view its perks.")
    );
    updatePriceDisplay(0, 0);
    return;
  }

  const list = createElement("ul");

  RANK_PERKS[rank].forEach((perk) => {
    list.appendChild(createElement("li", "", perk));
  });

  perksContainer.appendChild(list);

  updatePriceDisplay(RANK_PRICES[rank], 0);
}

function updatePriceDisplay(original, discount) {
  const originalElement = document.getElementById("original-price");
  const discountElement = document.getElementById("discount-amount");
  const finalElement = document.getElementById("final-price");

  const discountAmount = Math.min(
    Number(original) || 0,
    Number(discount) || 0
  );

  const finalAmount = Math.max(0, original - discountAmount);

  if (originalElement) {
    originalElement.textContent = formatPHP(original);
  }

  if (discountElement) {
    discountElement.textContent = "-" + formatPHP(discountAmount);
  }

  if (finalElement) {
    finalElement.textContent = formatPHP(finalAmount);
  }
}

/* =========================
   DISCOUNT CODE
========================= */

function setupDiscount() {
  const applyButton = document.getElementById("apply-discount");
  const codeInput = document.getElementById("discount-code");
  const rankSelect = document.getElementById("rank");
  const discountStatus = document.getElementById("discount-status");

  if (!applyButton || !codeInput || !rankSelect) return;

  rankSelect.addEventListener("change", () => {
    appliedDiscount = null;
    codeInput.value = "";

    setStatus(discountStatus, "");
    updateRankDisplay();
  });

  codeInput.addEventListener("input", () => {
    appliedDiscount = null;

    setStatus(discountStatus, "");

    const rank = rankSelect.value;
    updatePriceDisplay(RANK_PRICES[rank] || 0, 0);
  });

  applyButton.addEventListener("click", async () => {
    const code = codeInput.value.trim().toUpperCase();
    const rank = rankSelect.value;

    if (!rank || !RANK_PRICES[rank]) {
      setStatus(discountStatus, "Please select a valid rank first.");
      return;
    }

    if (!code) {
      setStatus(discountStatus, "Please enter a discount code.");
      return;
    }

    try {
      applyButton.disabled = true;
      applyButton.textContent = "Checking...";

      const data = await apiRequest("/api/discount/validate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          code,
          rank
        })
      });

      if (data.valid === false) {
        throw new Error(data.message || "Invalid or expired discount code.");
      }

      const percent = Number(
        data.discountPercent ??
        data.discount_percent ??
        data.discount ??
        0
      );

      if (!Number.isFinite(percent) || percent <= 0 || percent > 90) {
        throw new Error("The server returned an invalid discount.");
      }

      const original = RANK_PRICES[rank];

      const discountAmount =
        original * (percent / 100);

      appliedDiscount = {
        code,
        percent,
        rank
      };

      codeInput.value = code;

      updatePriceDisplay(original, discountAmount);

      setStatus(
        discountStatus,
        `${percent}% discount applied successfully!`,
        true
      );
    } catch (error) {
      appliedDiscount = null;

      updatePriceDisplay(RANK_PRICES[rank] || 0, 0);

      setStatus(discountStatus, error.message);
    } finally {
      applyButton.disabled = false;
      applyButton.textContent = "Apply";
    }
  });
}

/* =========================
   RANK STORE PAYMENT
========================= */

function setupStore() {
  const form = document.getElementById("store-form");
  const submitButton = document.getElementById("store-submit");
  const statusText = document.getElementById("store-status");
  const rankSelect = document.getElementById("rank");

  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(form);

    const rank = formData.get("rank");
    const ign = formData.get("ign");
    const edition = formData.get("edition");
    const receipt = formData.get("receipt");

    if (!RANK_PRICES[rank]) {
      setStatus(statusText, "Please select a valid rank.");
      return;
    }

    if (!validateMinecraftIGN(ign || "")) {
      setStatus(
        statusText,
        "Invalid Minecraft username. Use letters, numbers, dots, or underscores."
      );
      return;
    }

    if (!["Java", "Bedrock"].includes(edition)) {
      setStatus(statusText, "Please select Java or Bedrock Edition.");
      return;
    }

    if (!receipt || !receipt.size) {
      setStatus(statusText, "Please upload your payment screenshot.");
      return;
    }

    const login = await apiRequest("/api/me").catch(() => null);

    if (!login || !login.user) {
      setStatus(statusText, "Please login with Discord first.");
      return;
    }

    const code = document.getElementById("discount-code")?.value.trim() || "";

    if (code && (
      !appliedDiscount ||
      appliedDiscount.code !== code.toUpperCase() ||
      appliedDiscount.rank !== rank
    )) {
      setStatus(
        statusText,
        "Please apply your discount code again before submitting."
      );
      return;
    }

    try {
      submitButton.disabled = true;
      submitButton.textContent = "Submitting...";

      formData.set("discount_code", appliedDiscount ? appliedDiscount.code : "");

      await apiRequest("/api/payments", {
        method: "POST",
        body: formData
      });

      setStatus(
        statusText,
        "Payment submitted successfully! Please wait for staff verification.",
        true
      );

      form.reset();
      appliedDiscount = null;

      if (rankSelect) {
        updateRankDisplay();
      }

      setStatus(
        document.getElementById("discount-status"),
        ""
      );

      await loadLeaderboard();
      await loadRecentPayments();
    } catch (error) {
      setStatus(statusText, error.message);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Submit Payment";
    }
  });
}

/* =========================
   TOP CUSTOMERS
========================= */

async function loadLeaderboard() {
  const container = document.getElementById("leaderboard");

  if (!container) return;

  try {
    const data = await apiRequest("/api/leaderboard");

    const customers =
      Array.isArray(data) ? data :
      data.leaderboard || data.customers || data.topCustomers || [];

    container.replaceChildren();

    if (!customers.length) {
      container.appendChild(
        createElement("p", "", "No approved purchases yet.")
      );
      return;
    }

    customers.slice(0, 3).forEach((customer, index) => {
      const card = createElement("div", "leaderboard-item");

      const rankNumber = createElement(
        "span",
        "leaderboard-position",
        `#${index + 1}`
      );

      const details = createElement("div", "leaderboard-details");

      details.appendChild(
        createElement(
          "strong",
          "",
          customer.discord_username ||
          customer.username ||
          customer.name ||
          "Aetheris Player"
        )
      );

      details.appendChild(
        createElement(
          "p",
          "",
          formatPHP(customer.total_spent ?? customer.total ?? customer.amount ?? 0)
        )
      );

      const avatarUrl = customer.avatar || customer.discord_avatar;

      if (avatarUrl) {
        const avatar = createElement("img", "customer-avatar");
        avatar.src = avatarUrl;
        avatar.alt = "Customer avatar";
        avatar.loading = "lazy";
        avatar.onerror = () => avatar.remove();

        card.appendChild(avatar);
      }

      card.appendChild(rankNumber);
      card.appendChild(details);

      container.appendChild(card);
    });
  } catch (error) {
    container.replaceChildren(
      createElement("p", "", "Unable to load leaderboard.")
    );
  }
}

/* =========================
   RECENT PAYMENTS
========================= */

async function loadRecentPayments() {
  const container = document.getElementById("recent-payments");

  if (!container) return;

  try {
    const data = await apiRequest("/api/recent-payments");

    const payments =
      Array.isArray(data) ? data :
      data.payments || data.recentPayments || [];

    container.replaceChildren();

    if (!payments.length) {
      container.appendChild(
        createElement("p", "", "No approved payments yet.")
      );
      return;
    }

    payments.slice(0, 10).forEach((payment) => {
      const item = createElement("div", "recent-payment-item");

      const details = createElement("div", "recent-payment-details");

      details.appendChild(
        createElement(
          "strong",
          "",
          payment.discord_username ||
          payment.username ||
          "Aetheris Player"
        )
      );

      details.appendChild(
        createElement(
          "p",
          "",
          `${payment.rank || "Rank"} • ${payment.minecraft_ign || payment.ign || "Player"}`
        )
      );

      item.appendChild(details);

      item.appendChild(
        createElement(
          "strong",
          "recent-payment-amount",
          formatPHP(payment.amount)
        )
      );

      container.appendChild(item);
    });
  } catch (error) {
    container.replaceChildren(
      createElement("p", "", "Unable to load recent payments.")
    );
  }
}

/* =========================
   INITIALIZE
========================= */

document.addEventListener("DOMContentLoaded", () => {
  setupDiscordLogin();
  refreshLoginStatus();

  setupApplication();

  updateRankDisplay();
  setupDiscount();
  setupStore();

  loadLeaderboard();
  loadRecentPayments();
});
