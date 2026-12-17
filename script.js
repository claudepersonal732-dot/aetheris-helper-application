const form = document.getElementById("application");
const button = document.getElementById("submit");
const statusText = document.getElementById("status");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());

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