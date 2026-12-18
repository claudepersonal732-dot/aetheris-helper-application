
const API = "";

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

async function refreshLoginStatus() {
  const loginStatus = document.getElementById("login-status");
  const loginButton = document.getElementById("discord-login");
  const logoutButton = document.getElementById("discord-logout");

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
      window.location.href = "/auth/discord";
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
      submitButton.disabled = true;
      submitButton.textContent = "Submitting...";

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
      submitButton.disabled = false;
      submitButton.textContent = "Submit Application";
    }
  });
}

function setupStore() {
  const form = document.getElementById("store-form");
  const submitButton = document.getElementById("store-submit");
  const statusText = document.getElementById("store-status");

  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const ign = formData.get("ign");
    const edition = formData.get("edition");
    const receipt = formData.get("receipt");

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

    try {
      submitButton.disabled = true;
      submitButton.textContent = "Submitting...";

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
    } catch (error) {
      setStatus(statusText, error.message);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Submit Payment";
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  setupDiscordLogin();
  refreshLoginStatus();
  setupApplication();
  setupStore();
});
