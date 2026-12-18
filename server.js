require("dotenv").config();

const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const {
  Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, PermissionFlagsBits
} = require("discord.js");

const app = express();
const PORT = process.env.PORT || 3000;
const {
  DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_HELPER_ROLE_ID,
  DISCORD_APPLICATION_CHANNEL_ID, DISCORD_CLIENT_ID,
  DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, SESSION_SECRET
} = process.env;

const requiredEnv = [
  "DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "DISCORD_HELPER_ROLE_ID",
  "DISCORD_APPLICATION_CHANNEL_ID", "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET", "DISCORD_REDIRECT_URI"
];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) console.error("Missing environment variables:", missingEnv.join(", "));

const discord = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
let botReady = false;

discord.once("ready", () => {
  botReady = true;
  console.log(`Discord bot logged in as ${discord.user.tag}`);
});
discord.on("error", (error) => console.error("Discord client error:", error));

app.set("trust proxy", 1);
app.use(session({
  name: "aetheris.sid",
  secret: SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: "auto", sameSite: "lax", maxAge: 2 * 60 * 60 * 1000 }
}));
app.use(express.json({ limit: "20kb" }));
app.use(express.static(__dirname));

const requiredFields = [
  "ign", "age", "timezone", "country",
  "q1", "q2", "q3", "q4", "q5",
  "q6", "q7", "q8", "q9", "q10"
];

function clean(value, max = 900) {
  return String(value || "").trim().slice(0, max);
}

app.get("/auth/discord", (req, res) => {
  const state = crypto.randomBytes(24).toString("hex");
  req.session.oauthState = state;
  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

app.get("/auth/discord/callback", async (req, res) => {
  try {
    if (!req.query.code || !req.query.state || req.query.state !== req.session.oauthState) {
      return res.status(400).send("Discord login could not be verified. Please try again.");
    }
    delete req.session.oauthState;

    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code: String(req.query.code),
        redirect_uri: DISCORD_REDIRECT_URI
      })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("Discord OAuth token exchange failed:", tokenData);
      return res.status(502).send("Discord login failed. Please return to the application and try again.");
    }

    const userResponse = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const user = await userResponse.json();
    if (!userResponse.ok || !user.id) {
      return res.status(502).send("Could not retrieve your Discord account. Please try again.");
    }

    req.session.discordUser = {
      id: user.id,
      username: user.global_name || user.username,
      avatar: user.avatar || null
    };
    res.redirect("/");
  } catch (error) {
    console.error("Discord OAuth callback error:", error);
    res.status(500).send("Discord login failed. Please try again later.");
  }
});

app.get("/api/me", (req, res) => {
  res.json({ authenticated: Boolean(req.session.discordUser), user: req.session.discordUser || null });
});

app.post("/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.post("/api/apply", async (req, res) => {
  if (!req.session.discordUser) {
    return res.status(401).json({ error: "Please log in with Discord before submitting." });
  }
  if (!botReady) {
    return res.status(503).json({ error: "The application bot is still starting. Please try again shortly." });
  }

  const data = req.body || {};
  const missing = requiredFields.filter((key) => !clean(data[key]));
  if (missing.length) return res.status(400).json({ error: "Please complete every field." });

  const applicant = req.session.discordUser;
  const labels = [
    ["In-Game Name", "ign"], ["Age", "age"], ["Timezone", "timezone"], ["Country", "country"],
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

  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle("New Helper Application")
    .setDescription(`Applicant: <@${applicant.id}>\nDiscord: ${applicant.username}\nDiscord ID: \`${applicant.id}\``)
    .addFields(labels.map(([name, key]) => ({ name, value: clean(data[key], 900) || "—" })))
    .addFields({ name: "Status", value: "🟡 Pending review", inline: true })
    .setFooter({ text: "AETHERIS SMP • Helper Recruitment" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`aetheris_approve:${applicant.id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`aetheris_reject:${applicant.id}`).setLabel("Reject").setStyle(ButtonStyle.Danger)
  );

  try {
    const channel = await discord.channels.fetch(DISCORD_APPLICATION_CHANNEL_ID);
    if (!channel || !channel.isTextBased() || !channel.send) {
      return res.status(500).json({ error: "Application channel is not configured correctly." });
    }
    await channel.send({ embeds: [embed], components: [row], allowedMentions: { users: [] } });
    res.json({ ok: true, message: "Application submitted successfully!" });
  } catch (error) {
    console.error("Application delivery failed:", error);
    res.status(502).json({ error: "Could not send the application to Discord. Please try again later." });
  }
});

discord.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton()) return;
  const [action, applicantId] = interaction.customId.split(":");
  if (!["aetheris_approve", "aetheris_reject"].includes(action) || !applicantId) return;

  try {
    if (!interaction.inGuild() || interaction.guildId !== DISCORD_GUILD_ID) {
      return interaction.reply({ content: "This button can only be used in the Aetheris server.", ephemeral: true });
    }
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const helperRole = await interaction.guild.roles.fetch(DISCORD_HELPER_ROLE_ID);
    if (!helperRole) return interaction.reply({ content: "Helper role was not found. Check DISCORD_HELPER_ROLE_ID.", ephemeral: true });

    const canReview = member.permissions.has(PermissionFlagsBits.ManageRoles) ||
      member.permissions.has(PermissionFlagsBits.Administrator);
    if (!canReview) {
      return interaction.reply({ content: "You do not have permission to review applications.", ephemeral: true });
    }

    if (action === "aetheris_approve") {
      const applicantMember = await interaction.guild.members.fetch(applicantId).catch(() => null);
      if (!applicantMember) {
        return interaction.reply({ content: "Applicant is no longer a member of this Discord server, so the Helper role could not be assigned.", ephemeral: true });
      }
      await applicantMember.roles.add(helperRole, `Aetheris Helper application approved by ${interaction.user.tag}`);
      const updated = EmbedBuilder.from(interaction.message.embeds[0])
        .setColor(0x22C55E)
        .addFields({ name: "Decision", value: `✅ Approved by ${interaction.user}` });
      await interaction.update({ embeds: [updated], components: [] });
    } else {
      const updated = EmbedBuilder.from(interaction.message.embeds[0])
        .setColor(0xEF4444)
        .addFields({ name: "Decision", value: `❌ Rejected by ${interaction.user}` });
      await interaction.update({ embeds: [updated], components: [] });
    }
  } catch (error) {
    console.error("Application review failed:", error);
    const message = "Could not process this decision. Check bot permissions and role hierarchy.";
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: message, ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
    }
  }
});

app.get("/health", (req, res) => res.json({ ok: true, botReady }));

app.listen(PORT, () => console.log(`Aetheris application website running on port ${PORT}`));

if (DISCORD_BOT_TOKEN) {
  discord.login(DISCORD_BOT_TOKEN).catch((error) => console.error("Discord bot login failed:", error));
}
