
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const multer = require("multer");
const { Rcon } = require("rcon-client");
const { createClient } = require("@supabase/supabase-js");

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  AttachmentBuilder
} = require("discord.js");

const app = express();
const PORT = process.env.PORT || 3000;

const {
  DISCORD_BOT_TOKEN,
  DISCORD_GUILD_ID,
  DISCORD_HELPER_ROLE_ID,
  DISCORD_APPLICATION_CHANNEL_ID,
  DISCORD_CLIENT_ID,
  DISCORD_CLIENT_SECRET,
  DISCORD_REDIRECT_URI,
  SESSION_SECRET,
  DISCORD_PAYMENT_CHANNEL_ID,
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  RCON_HOST,
  RCON_PORT,
  RCON_PASSWORD,
  GCASH_NUMBER,
  GCASH_ACCOUNT_NAME
} = process.env;

// ==========================================
// CONFIGURATION
// ==========================================

const requiredEnv = [
  "DISCORD_BOT_TOKEN",
  "DISCORD_GUILD_ID",
  "DISCORD_HELPER_ROLE_ID",
  "DISCORD_APPLICATION_CHANNEL_ID",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "DISCORD_REDIRECT_URI",
  "SESSION_SECRET"
];

const missingEnv = requiredEnv.filter(key => !process.env[key]);

if (missingEnv.length) {
  console.error("Missing environment variables:", missingEnv.join(", "));
}

const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false
        }
      })
    : null;

const RANKS = Object.freeze({
  Vortex: 350,
  Nimbus: 300,
  Solstice: 250,
  Testing: 1
});

const ALLOWED_PAGES = ["/", "/application", "/store"];

function clean(value, max = 900) {
  return String(value || "").trim().slice(0, max);
}

function paymentsReady() {
  return Boolean(
    supabase &&
    DISCORD_PAYMENT_CHANNEL_ID &&
    GCASH_NUMBER &&
    GCASH_ACCOUNT_NAME
  );
}

function rconReady() {
  return Boolean(RCON_HOST && RCON_PORT && RCON_PASSWORD);
}

// ==========================================
// DISCORD BOT
// ==========================================

const discord = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers
  ]
});

let botReady = false;

discord.once("ready", () => {
  botReady = true;
  console.log(`Discord bot logged in as ${discord.user.tag}`);
});

discord.on("error", error => {
  console.error("Discord client error:", error);
});

// ==========================================
// EXPRESS AND SESSION
// ==========================================

app.set("trust proxy", 1);

app.use(session({
  name: "aetheris.sid",
  secret: SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: "auto",
    sameSite: "lax",
    maxAge: 2 * 60 * 60 * 1000
  }
}));

app.use(express.json({ limit: "20kb" }));

app.use(express.static(__dirname));

// ==========================================
// SCREENSHOT UPLOAD
// ==========================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, callback) => {
    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return callback(
        new Error("Only PNG, JPG, and WEBP screenshots are allowed.")
      );
    }

    callback(null, true);
  }
});

// ==========================================
// WEBSITE PAGES
// ==========================================

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/index.html");
});

app.get("/application", (req, res) => {
  res.sendFile(__dirname + "/application.html");
});

app.get("/store", (req, res) => {
  res.sendFile(__dirname + "/store.html");
});

// ==========================================
// AUTHENTICATION
// ==========================================

function requireLogin(req, res, next) {
  if (!req.session.discordUser) {
    return res.status(401).json({
      error: "Please log in with Discord first."
    });
  }

  next();
}

app.get("/auth/discord", (req, res) => {
  const requestedPage = String(req.query.next || "/");

  req.session.loginRedirect = ALLOWED_PAGES.includes(requestedPage)
    ? requestedPage
    : "/";

  const state = crypto.randomBytes(24).toString("hex");

  req.session.oauthState = state;

  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state
  });

  res.redirect(
    `https://discord.com/oauth2/authorize?${params.toString()}`
  );
});

app.get("/auth/discord/callback", async (req, res) => {
  try {
    if (
      !req.query.code ||
      !req.query.state ||
      req.query.state !== req.session.oauthState
    ) {
      return res.status(400).send(
        "Discord login could not be verified. Please try again."
      );
    }

    delete req.session.oauthState;

    const tokenResponse = await fetch(
      "https://discord.com/api/oauth2/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          client_id: DISCORD_CLIENT_ID,
          client_secret: DISCORD_CLIENT_SECRET,
          grant_type: "authorization_code",
          code: String(req.query.code),
          redirect_uri: DISCORD_REDIRECT_URI
        })
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("OAuth token error:", tokenData);

      return res.status(502).send(
        "Discord login failed. Please try again."
      );
    }

    const userResponse = await fetch(
      "https://discord.com/api/users/@me",
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`
        }
      }
    );

    const user = await userResponse.json();

    if (!userResponse.ok || !user.id) {
      return res.status(502).send(
        "Could not retrieve your Discord account."
      );
    }

    req.session.discordUser = {
      id: user.id,
      username: user.global_name || user.username,
      avatar: user.avatar || null
    };

    const redirectTo = ALLOWED_PAGES.includes(
      req.session.loginRedirect
    )
      ? req.session.loginRedirect
      : "/";

    delete req.session.loginRedirect;

    res.redirect(redirectTo);

  } catch (error) {
    console.error("OAuth callback error:", error);

    res.status(500).send(
      "Discord login failed. Please try again later."
    );
  }
});

app.get("/api/me", (req, res) => {
  res.json({
    authenticated: Boolean(req.session.discordUser),
    user: req.session.discordUser || null
  });
});

app.post("/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("aetheris.sid");
    res.json({ ok: true });
  });
});

// ==========================================
// STORE CONFIGURATION
// ==========================================

app.get("/api/store-config", requireLogin, (req, res) => {
  if (!paymentsReady()) {
    return res.status(503).json({
      error: "The rank store is not configured yet."
    });
  }

  res.json({
    gcashNumber: GCASH_NUMBER,
    gcashAccountName: GCASH_ACCOUNT_NAME,
    ranks: RANKS
  });
});

// ==========================================
// HELPER APPLICATION
// ==========================================

const requiredFields = [
  "ign",
  "age",
  "timezone",
  "country",
  "q1",
  "q2",
  "q3",
  "q4",
  "q5",
  "q6",
  "q7",
  "q8",
  "q9",
  "q10"
];

app.post("/api/apply", requireLogin, async (req, res) => {
  if (!botReady) {
    return res.status(503).json({
      error: "Application bot is still starting."
    });
  }

  const data = req.body || {};

  const missing = requiredFields.filter(
    key => !clean(data[key])
  );

  if (missing.length) {
    return res.status(400).json({
      error: "Please complete every field."
    });
  }

  const applicant = req.session.discordUser;

  const labels = [
    ["In-Game Name", "ign"],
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

  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle("New Helper Application")
    .setDescription(
      `Applicant: <@${applicant.id}>\n` +
      `Discord: ${applicant.username}\n` +
      `Discord ID: \`${applicant.id}\``
    )
    .addFields(
      labels.map(([name, key]) => ({
        name,
        value: clean(data[key], 900) || "—"
      }))
    )
    .addFields({
      name: "Status",
      value: "🟡 Pending review",
      inline: true
    })
    .setFooter({
      text: "AETHERIS SMP • Helper Recruitment"
    })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`aetheris_approve:${applicant.id}`)
      .setLabel("Approve")
      .setStyle(ButtonStyle.Success),

    new ButtonBuilder()
      .setCustomId(`aetheris_reject:${applicant.id}`)
      .setLabel("Reject")
      .setStyle(ButtonStyle.Danger)
  );

  try {
    const channel = await discord.channels.fetch(
      DISCORD_APPLICATION_CHANNEL_ID
    );

    if (!channel || !channel.isTextBased() || !channel.send) {
      return res.status(500).json({
        error: "Application channel is not configured correctly."
      });
    }

    await channel.send({
      embeds: [embed],
      components: [row],
      allowedMentions: { users: [] }
    });

    res.json({
      ok: true,
      message: "Application submitted successfully!"
    });

  } catch (error) {
    console.error("Application delivery failed:", error);

    res.status(502).json({
      error: "Could not send the application to Discord."
    });
  }
});

// ==========================================
// GCASH RANK PAYMENTS
// ==========================================

app.post(
  "/api/payments",
  requireLogin,
  upload.single("receipt"),
  async (req, res) => {

    if (!botReady || !paymentsReady()) {
      return res.status(503).json({
        error: "The rank store is not configured yet."
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "Please upload your GCash payment screenshot."
      });
    }

    const rank = clean(req.body?.rank, 30);
    const ign = clean(req.body?.ign, 32);
    const reference = clean(req.body?.reference, 100);

    if (!Object.prototype.hasOwnProperty.call(RANKS, rank)) {
      return res.status(400).json({
        error: "Please select a valid rank."
      });
    }

    if (!/^[A-Za-z0-9_]{3,16}$/.test(ign)) {
      return res.status(400).json({
        error: "Please enter a valid Minecraft username."
      });
    }

    if (reference.length < 5) {
      return res.status(400).json({
        error: "Please enter your GCash reference number."
      });
    }

    try {
      const { data: payment, error } = await supabase
        .from("aetheris_payments")
        .insert({
          discord_id: req.session.discordUser.id,
          discord_username: req.session.discordUser.username,
          minecraft_ign: ign,
          rank,
          amount: RANKS[rank],
          reference,
          status: "pending"
        })
        .select("id")
        .single();

      if (error) {
        if (error.code === "23505") {
          return res.status(409).json({
            error: "That GCash reference number has already been submitted."
          });
        }

        console.error("Payment database error:", error);

        return res.status(502).json({
          error: "Could not save payment submission."
        });
      }

      const channel = await discord.channels.fetch(
        DISCORD_PAYMENT_CHANNEL_ID
      );

      if (!channel || !channel.isTextBased() || !channel.send) {
        throw new Error("Payment review channel is unavailable.");
      }

      const fileName = `gcash-receipt-${payment.id}.png`;

      const attachment = new AttachmentBuilder(
        req.file.buffer,
        { name: fileName }
      );

      const embed = new EmbedBuilder()
        .setColor(0xF59E0B)
        .setTitle("New GCash Rank Payment")
        .setDescription(
          `Player: <@${req.session.discordUser.id}>\n` +
          `Discord ID: \`${req.session.discordUser.id}\``
        )
        .addFields(
          {
            name: "Minecraft IGN",
            value: ign,
            inline: true
          },
          {
            name: "Requested Rank",
            value: rank,
            inline: true
          },
          {
            name: "Amount",
            value: `₱${RANKS[rank]}`,
            inline: true
          },
          {
            name: "GCash Reference",
            value: `\`${reference}\``
          },
          {
            name: "Status",
            value: "🟡 Pending manual payment verification"
          }
        )
        .setImage(`attachment://${fileName}`)
        .setFooter({
          text: `Payment ID: ${payment.id}`
        })
        .setTimestamp();

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`aetheris_pay_approve:${payment.id}`)
          .setLabel("Approve Payment")
          .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
          .setCustomId(`aetheris_pay_reject:${payment.id}`)
          .setLabel("Reject Payment")
          .setStyle(ButtonStyle.Danger)
      );

      const message = await channel.send({
        embeds: [embed],
        files: [attachment],
        components: [row],
        allowedMentions: { users: [] }
      });

      await supabase
        .from("aetheris_payments")
        .update({ discord_message_id: message.id })
        .eq("id", payment.id);

      res.json({
        ok: true,
        message: "Payment submitted. Staff will verify your GCash transaction."
      });

    } catch (error) {
      console.error("Payment submission failed:", error);

      res.status(502).json({
        error: "Could not send payment for review. Contact staff before submitting again."
      });
    }
  }
);

// ==========================================
// RCON / LUCKPERMS
// ==========================================

async function runLuckPerms(ign, rank) {
  if (!rconReady()) {
    throw new Error("RCON is not configured.");
  }

  const rcon = await Rcon.connect({
    host: RCON_HOST,
    port: Number(RCON_PORT),
    password: RCON_PASSWORD,
    timeout: 10000
  });

  try {
    return await rcon.send(
      `lp user ${ign} parent set ${rank.toLowerCase()}`
    );
  } finally {
    rcon.end();
  }
}

// ==========================================
// PAYMENT REVIEW
// ==========================================

async function handlePaymentDecision(
  interaction,
  paymentId,
  approve
) {
  if (
    !interaction.inGuild() ||
    interaction.guildId !== DISCORD_GUILD_ID
  ) {
    return interaction.reply({
      content: "This button can only be used in Aetheris.",
      ephemeral: true
    });
  }

  const member = await interaction.guild.members.fetch(
    interaction.user.id
  );

  const canReview =
    member.permissions.has(PermissionFlagsBits.ManageRoles) ||
    member.permissions.has(PermissionFlagsBits.Administrator);

  if (!canReview) {
    return interaction.reply({
      content: "You do not have permission to review payments.",
      ephemeral: true
    });
  }

  if (!paymentsReady()) {
    return interaction.reply({
      content: "Payment system is not configured.",
      ephemeral: true
    });
  }

  if (approve && !rconReady()) {
    return interaction.reply({
      content: "RCON is not configured. Contact the administrator.",
      ephemeral: true
    });
  }

  await interaction.deferReply({ ephemeral: true });

  const { data: payment, error: readError } = await supabase
    .from("aetheris_payments")
    .select("id, minecraft_ign, rank, amount, status, discord_id")
    .eq("id", paymentId)
    .maybeSingle();

  if (readError || !payment) {
    return interaction.editReply("Payment record not found.");
  }

  if (payment.status !== "pending") {
    return interaction.editReply(
      `Already processed: ${payment.status}`
    );
  }

  if (!approve) {
    const { data: changed, error } = await supabase
      .from("aetheris_payments")
      .update({
        status: "rejected",
        reviewed_by: interaction.user.id,
        reviewed_at: new Date().toISOString()
      })
      .eq("id", paymentId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (error || !changed) {
      return interaction.editReply(
        "This payment was already processed."
      );
    }

    const rejected = EmbedBuilder
      .from(interaction.message.embeds[0])
      .setColor(0xEF4444)
      .addFields({
        name: "Decision",
        value: `❌ Rejected by ${interaction.user}`
      });

    await interaction.message.edit({
      embeds: [rejected],
      components: []
    });

    return interaction.editReply("Payment rejected.");
  }

  const { data: claimed, error: claimError } = await supabase
    .from("aetheris_payments")
    .update({
      status: "processing",
      reviewed_by: interaction.user.id,
      reviewed_at: new Date().toISOString()
    })
    .eq("id", paymentId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (claimError || !claimed) {
    return interaction.editReply(
      "This payment was already processed."
    );
  }

  try {
    // Staff must manually verify the GCash transaction first.
    const commandResult = await runLuckPerms(
      payment.minecraft_ign,
      payment.rank
    );

    const { error: finishError } = await supabase
      .from("aetheris_payments")
      .update({
        status: "approved",
        rcon_result: clean(commandResult, 500)
      })
      .eq("id", paymentId)
      .eq("status", "processing");

    if (finishError) throw finishError;

    const approved = EmbedBuilder
      .from(interaction.message.embeds[0])
      .setColor(0x22C55E)
      .addFields({
        name: "Decision",
        value: `✅ Approved by ${interaction.user}\nRank assigned.`
      });

    await interaction.message.edit({
      embeds: [approved],
      components: []
    });

    return interaction.editReply(
      `Approved. Rank command sent for ${payment.minecraft_ign}.`
    );

  } catch (error) {
    console.error("Rank grant failed:", error);

    await supabase
      .from("aetheris_payments")
      .update({
        status: "pending",
        reviewed_by: null,
        reviewed_at: null
      })
      .eq("id", paymentId)
      .eq("status", "processing");

    return interaction.editReply(
      "Could not assign rank. Check RCON settings and Render logs."
    );
  }
}

// ==========================================
// HELPER AND PAYMENT DISCORD BUTTONS
// ==========================================

discord.on("interactionCreate", async interaction => {
  if (!interaction.isButton()) return;

  const [action, id] = interaction.customId.split(":");

  if (!id) return;

  try {
    if (
      ["aetheris_pay_approve", "aetheris_pay_reject"].includes(action)
    ) {
      return await handlePaymentDecision(
        interaction,
        id,
        action === "aetheris_pay_approve"
      );
    }

    if (
      !["aetheris_approve", "aetheris_reject"].includes(action)
    ) {
      return;
    }

    if (
      !interaction.inGuild() ||
      interaction.guildId !== DISCORD_GUILD_ID
    ) {
      return interaction.reply({
        content: "This button can only be used in Aetheris.",
        ephemeral: true
      });
    }

    const member = await interaction.guild.members.fetch(
      interaction.user.id
    );

    const helperRole = await interaction.guild.roles.fetch(
      DISCORD_HELPER_ROLE_ID
    );

    if (!helperRole) {
      return interaction.reply({
        content: "Helper role was not found.",
        ephemeral: true
      });
    }

    const canReview =
      member.permissions.has(PermissionFlagsBits.ManageRoles) ||
      member.permissions.has(PermissionFlagsBits.Administrator);

    if (!canReview) {
      return interaction.reply({
        content: "You do not have permission to review applications.",
        ephemeral: true
      });
    }

    if (action === "aetheris_approve") {
      const applicantMember = await interaction.guild.members
        .fetch(id)
        .catch(() => null);

      if (!applicantMember) {
        return interaction.reply({
          content: "Applicant is no longer in the Discord server.",
          ephemeral: true
        });
      }

      await applicantMember.roles.add(
        helperRole,
        `Approved by ${interaction.user.tag}`
      );

      const updated = EmbedBuilder
        .from(interaction.message.embeds[0])
        .setColor(0x22C55E)
        .addFields({
          name: "Decision",
          value: `✅ Approved by ${interaction.user}`
        });

      await interaction.update({
        embeds: [updated],
        components: []
      });

    } else {
      const updated = EmbedBuilder
        .from(interaction.message.embeds[0])
        .setColor(0xEF4444)
        .addFields({
          name: "Decision",
          value: `❌ Rejected by ${interaction.user}`
        });

      await interaction.update({
        embeds: [updated],
        components: []
      });
    }

  } catch (error) {
    console.error("Discord button error:", error);

    const message =
      "Could not process this decision. Check bot permissions and role hierarchy.";

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({
        content: message,
        ephemeral: true
      }).catch(() => {});
    } else {
      await interaction.reply({
        content: message,
        ephemeral: true
      }).catch(() => {});
    }
  }
});

// ==========================================
// ERROR HANDLER
// ==========================================

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      error: error.code === "LIMIT_FILE_SIZE"
        ? "Screenshot must be 5 MB or smaller."
        : "Screenshot upload failed."
    });
  }

  if (error) {
    return res.status(400).json({
      error: error.message || "Request failed."
    });
  }

  next();
});

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    botReady,
    paymentsConfigured: paymentsReady(),
    rconConfigured: rconReady()
  });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
  console.log(`Aetheris website running on port ${PORT}`);
});

if (DISCORD_BOT_TOKEN) {
  discord.login(DISCORD_BOT_TOKEN).catch(error => {
    console.error("Discord bot login failed:", error);
  });
}
