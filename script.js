
async function getMe() {
  const response = await fetch("/api/me");
  if (!response.ok) throw new Error("Could not check login.");
  return response.json();
}

function setStatus(element, message, type = "") {
  if (!element) return;
  element.textContent = message;
  element.className = "status-message " + type;
}

function setLoading(button, loading, originalText) {
  if (!button) return;
  button.disabled = loading;
  button.textContent = loading ? "Please wait..." : originalText;
}

async function setupLogout() {
  const button = document.getElementById("logout-button");
  if (!button) return;

  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await fetch("/auth/logout", { method: "POST" });
      window.location.href = "/";
    } catch {
      button.disabled = false;
    }
  });
}

async function setupApplication() {
  const loginPanel = document.getElementById("login-panel");
  const applicationPanel = document.getElementById("application-panel");

  if (!loginPanel || !applicationPanel) return;

  try {
    const data = await getMe();

    if (!data.loggedIn) return;

    loginPanel.classList.add("hidden");
    applicationPanel.classList.remove("hidden");

    document.getElementById("application-user").textContent =
      data.user?.username || "Discord User";

    const form = document.getElementById("application-form");
    const button = document.getElementById("application-submit");
    const status = document.getElementById("application-status");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      setStatus(status, "");
      setLoading(button, true, "Submit Application");

      try {
        const formData = new FormData(form);
        const payload = Object.fromEntries(formData.entries());

        const response = await fetch("/api/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
          throw new Error(result.error || "Application submission failed.");
        }

        setStatus(status, "Your application has been submitted successfully!", "success");
        form.reset();
      } catch (error) {
        setStatus(status, error.message, "error");
      } finally {
        setLoading(button, false, "Submit Application");
      }
    });

    await setupLogout();

  } catch (error) {
    setStatus(
      document.getElementById("application-status"),
      error.message,
      "error"
    );
  }
}

async function setupStore() {
  const loginPanel = document.getElementById("store-login-panel");
  const storePanel = document.getElementById("store-panel");

  if (!loginPanel || !storePanel) return;

  try {
    const data = await getMe();

    if (!data.loggedIn) return;

    loginPanel.classList.add("hidden");
    storePanel.classList.remove("hidden");

    document.getElementById("store-user").textContent =
      data.user?.username || "Discord User";

    const configResponse = await fetch("/api/store-config");

    if (!configResponse.ok) {
      throw new Error("Could not load store configuration.");
    }

    const config = await configResponse.json();

    document.getElementById("gcash-number").textContent =
      config.gcashNumber || "Unavailable";

    document.getElementById("gcash-name").textContent =
      config.gcashAccountName || "Unavailable";

    const form = document.getElementById("payment-form");
    const button = document.getElementById("payment-submit");
    const status = document.getElementById("payment-status");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      setStatus(status, "");
      setLoading(button, true, "Submit Purchase");

      try {
        const formData = new FormData(form);

        const response = await fetch("/api/payments", {
          method: "POST",
          body: formData
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
          throw new Error(result.error || "Purchase submission failed.");
        }

        setStatus(
          status,
          "Purchase submitted! Please wait for staff to verify your payment.",
          "success"
        );

        form.reset();

      } catch (error) {
        setStatus(status, error.message, "error");
      } finally {
        setLoading(button, false, "Submit Purchase");
      }
    });

    await setupLogout();

  } catch (error) {
    setStatus(
      document.getElementById("payment-status"),
      error.message,
      "error"
    );
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupApplication();
  setupStore();
});
