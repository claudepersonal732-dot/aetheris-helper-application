require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;

app.use(express.json({ limit: "20kb" }));
app.use(express.static(__dirname));

const requiredFields = [
  "ign", "discord", "age", "timezone", "country",
  "q1", "q2", "q3", "q4", "q5",
  "q6", "q7", "q8", "q9", "q10"
];

function clean(value, max = 900) {
  return String(value || "").trim().slice(0, max);
}

app.post("/api/apply", async (req, res) => {
  if (!WEBHOOK_URL) {
    return res.status(503).json({
      error: "The application system is not configured yet. Please contact staff."
    });
  }

  const data = req.body || {};
  const missing = requiredFields.filter((key) => !clean(data[key]));
  if (missing.length) {
    return res.status(400).json({ error: "Please complete every field." });
  }

  const labels = [
    ["In-Game Name", "ign"],
    ["Discord Username", "discord"],
    ["Age", "age"],
    ["Timezone", "timezone"],
    ["Country", "country"],
    ["1. How long have you been playing on Aetheris SMP?", "q1"],
    ["2. How many hours can you dedicate to the server daily?", "q2"],
    ["3. Why do you want to become a Helper?", "q3"],
    ["4. What would you do if two players were arguing in chat?", "q4"],
    ["5. What would you do if your friend broke a server rule?", "q5"],
    ["6. How would you handle a player reporting a hacker?", "q6"],
    ["7. Do you have any previous staff experience?", "q7"],
    ["8. What qualities make you suitable for this position?", "q8"],
    ["9. Are you willing to follow all staff rules and instructions?", "q9"],
    ["10. Why should we choose you over other applicants?", "q10"]
  ];

  const fields = labels.map(([name, key]) => ({
    name,
    value: clean(data[key], 900),
    inline: false
  }));

  try {
    const response = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "Aetheris Applications",
        embeds: [{
          title: "New Helper Application",
          description: "A new Helper application has been submitted.",
          color: 0x8B5CF6,
          fields,
          footer: { text: "AETHERIS SMP • Helper Recruitment" },
          timestamp: new Date().toISOString()
        }],
        allowed_mentions: { parse: [] }
      })
    });

    if (!response.ok) {
      console.error("Discord webhook returned status:", response.status);
      return res.status(502).json({ error: "Could not send the application to Discord. Please try again later." });
    }

    return res.json({ ok: true, message: "Application submitted successfully!" });
  } catch (error) {
    console.error("Application delivery failed:", error.message);
    return res.status(502).json({ error: "Something went wrong while sending your application." });
  }
});

app.listen(PORT, () => {
  console.log(`Aetheris application website running on port ${PORT}`);
});