
const form = document.getElementById("application");
const button = document.getElementById("submit");
const statusText = document.getElementById("status");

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

let appliedDiscount = null;

function formatPHP(amount) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2
  }).format(Number(amount) || 0);
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.ok === false) {
    throw new Error(
      data.error || data.message || "Request failed."
    );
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
      if (loginStatus) {
        loginStatus.textContent =
          `Logged in as ${data.user.username}`;
      }

      if (loginButton) {
        loginButton.style.display = "none";
      }

      if (logoutButton) {
        logoutButton.style.display = "inline-block";
      }
    } else {
      if (loginStatus) {
        loginStatus.textContent = "Not logged in";
      }

      if (loginButton) {
        loginButton.style.display = "inline-block";
      }

      if (logoutButton) {
        logoutButton.style.display = "none";
      }
    }
  } catch {
    if (loginStatus) {
      loginStatus.textContent =
        "Unable to check login status";
    }
  }
}

/* HELPER APPLICATION */

if (form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (button) {
      button.disabled = true;
      button.textContent = "Submitting...";
    }

    if (statusText) {
      statusText.textContent =
        "Submitting your application...";
    }

    try {
      const formData = new FormData(form);

      const data = await apiRequest("/api/application", {
        method: "POST",
        body: formData
      });

      if (statusText) {
        statusText.textContent =
          data.message ||
          "Application submitted successfully!";
      }

      form.reset();
    } catch (error) {
      if (statusText) {
        statusText.textContent = error.message;
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Submit Application";
      }
    }
  });
}

/* STORE ELEMENTS */

const rankSelect = document.getElementById("rank");
const rankPerks = document.getElementById("rank-perks");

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

/* IMPORTANT: Matches store.html */

const paymentStatus =
  document.getElementById("store-status");

/* RANK DISPLAY */

function getSelectedRank() {
  return rankSelect ? rankSelect.value : "";
}

function updateRankDisplay() {
  const rank = getSelectedRank();
  const price = RANK_PRICES[rank];

  appliedDiscount = null;

  if (discountStatus) {
    discountStatus.textContent = "";
  }

  if (discountInput) {
    discountInput.value = "";
  }

  if (rankPerks) {
    rankPerks.innerHTML = "";

    if (RANK_PERKS[rank]) {
      const heading = document.createElement("h3");
      heading.textContent = `${rank} Perks`;

      const list = document.createElement("ul");

      RANK_PERKS[rank].forEach((perk) => {
        const item = document.createElement("li");
        item.textContent = perk;
        list.appendChild(item);
      });

      rankPerks.append(heading, list);
    }
  }

  updatePriceDisplay(price || 0, 0);
}

function updatePriceDisplay(original, discountPercent) {
  const discount =
    original * (discountPercent / 100);

  const finalPrice = original - discount;

  if (originalPriceElement) {
    originalPriceElement.textContent =
      formatPHP(original);
  }

  if (discountAmountElement) {
    discountAmountElement.textContent =
      `-${formatPHP(discount)}`;
  }

  if (finalPriceElement) {
    finalPriceElement.textContent =
      formatPHP(finalPrice);
  }
}

if (rankSelect) {
  rankSelect.addEventListener(
    "change",
    updateRankDisplay
  );
}

/* DISCOUNT CODE */

if (applyDiscountButton) {
  applyDiscountButton.addEventListener(
    "click",
    async () => {
      const code = discountInput?.value.trim();
      const rank = getSelectedRank();

      if (!rank || !RANK_PRICES[rank]) {
        if (discountStatus) {
          discountStatus.textContent =
            "Please select a rank first.";
        }
        return;
      }

      if (!code) {
        if (discountStatus) {
          discountStatus.textContent =
            "Enter a discount code.";
        }
        return;
      }

      applyDiscountButton.disabled = true;
      applyDiscountButton.textContent = "Checking...";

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

        appliedDiscount = {
          code: data.code,
          discountPercent: Number(
            data.discountPercent
          )
        };

        updatePriceDisplay(
          Number(data.originalAmount),
          Number(data.discountPercent)
        );

        if (discountStatus) {
          discountStatus.textContent =
            `${data.discountPercent}% discount applied successfully!`;
        }
      } catch (error) {
        appliedDiscount = null;

        updatePriceDisplay(
          RANK_PRICES[rank],
          0
        );

        if (discountStatus) {
          discountStatus.textContent =
            error.message;
        }
      } finally {
        applyDiscountButton.disabled = false;
        applyDiscountButton.textContent = "Apply";
      }
    }
  );
}

/* PAYMENT SUBMISSION */

if (paymentForm) {
  paymentForm.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();

      const rank = getSelectedRank();

      if (!rank || !RANK_PRICES[rank]) {
        if (paymentStatus) {
          paymentStatus.textContent =
            "Please select a rank.";
        }
        return;
      }

      const submitButton =
        paymentForm.querySelector(
          'button[type="submit"]'
        );

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = "Submitting...";
      }

      if (paymentStatus) {
        paymentStatus.textContent =
          "Submitting payment...";
      }

      try {
        const formData =
          new FormData(paymentForm);

        formData.set("rank", rank);

        if (appliedDiscount?.code) {
          formData.set(
            "discount_code",
            appliedDiscount.code
          );
        } else {
          formData.delete("discount_code");
        }

        const data = await apiRequest(
          "/api/payments",
          {
            method: "POST",
            body: formData
          }
        );

        if (paymentStatus) {
          paymentStatus.textContent =
            data.message ||
            "Payment submitted! Please wait for staff verification.";
        }

        paymentForm.reset();
        appliedDiscount = null;
        updateRankDisplay();

      } catch (error) {
        if (paymentStatus) {
          paymentStatus.textContent =
            error.message;
        }
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent =
            "Submit Payment";
        }
      }
    }
  );
}

/* TOP CUSTOMERS */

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

    container.innerHTML = "";

    if (
      !data.customers ||
      data.customers.length === 0
    ) {
      container.textContent =
        "No customers yet.";
      return;
    }

    data.customers.forEach((customer) => {
      const item = document.createElement("div");
      item.className = "leaderboard-item";

      const position = document.createElement("span");
      position.className = "leaderboard-position";
      position.textContent =
        `#${customer.position}`;

      const avatar = document.createElement("img");
      avatar.className = "customer-avatar";
      avatar.alt = "";
      avatar.src =
        customer.avatar || "/default-avatar.png";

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

    console.error(error);
  }
}

/* RECENT PAYMENTS */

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

    container.innerHTML = "";

    if (
      !data.payments ||
      data.payments.length === 0
    ) {
      container.textContent =
        "No recent payments yet.";
      return;
    }

    data.payments.forEach((payment) => {
      const item = document.createElement("div");
      item.className = "recent-payment-item";

      const avatar = document.createElement("img");
      avatar.className = "customer-avatar";
      avatar.alt = "";
      avatar.src =
        payment.avatar || "/default-avatar.png";

      const details = document.createElement("div");
      details.className =
        "recent-payment-details";

      const username = document.createElement("strong");
      username.textContent =
        payment.username || "Player";

      const rank = document.createElement("span");
      rank.textContent =
        `${payment.rank || "Rank"} Rank Purchase`;

      details.append(username, rank);
      item.append(avatar, details);

      container.appendChild(item);
    });

  } catch (error) {
    container.textContent =
      "Unable to load Recent Payments.";

    console.error(error);
  }
}

/* INITIALIZE */

document.addEventListener(
  "DOMContentLoaded",
  () => {
    refreshLoginStatus();
    updateRankDisplay();
    loadLeaderboard();
    loadRecentPayments();
  }
);
