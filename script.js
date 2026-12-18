const form = document.getElementById("application");
const button = document.getElementById("submit");
const statusText = document.getElementById("status");
const loginStatus = document.getElementById("login-status");
const loginButton = document.getElementById("discord-login");
const logoutButton = document.getElementById("discord-logout");

async function refreshLogin() {
  try {
    const response = await fetch("/api/me");
    const result = await response.json();
    if (result.authenticated) {
      loginStatus.textContent = `Logged in as ${result.user.username}. You can now submit your application.`;
      loginButton.hidden = true;
      logoutButton.hidden = false;
      form.hidden = false;
    } else {
      loginStatus.textContent = "Please log in with Discord to continue.";
      loginButton.hidden = false;
      logoutButton.hidden = true;
      form.hidden = true;
    }
  } catch {
    loginStatus.textContent = "Could not check Discord login. Please refresh the page.";
  }
}

logoutButton.addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  form.reset();
  await refreshLogin();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  button.textContent = "SUBMITTING...";
  statusText.textContent = "";
  try {
    const response = await fetch("/api/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Submission failed.");
    statusText.textContent = "Application submitted successfully! Thank you for applying.";
    form.reset();
  } catch (error) {
    statusText.textContent = error.message || "Something went wrong. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "SUBMIT APPLICATION";
  }
});

refreshLogin();
