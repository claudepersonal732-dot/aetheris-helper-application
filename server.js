// Load .env if dotenv is installed (Render env variables work without it)
try {
  require("dotenv").config();
} catch (error) {
  // dotenv not installed - using environment variables from the host
}

const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const path = require("path");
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
  AttachmentBuilder,
  PermissionsBitField
} = require("discord.js");

const app = express();
const PORT = process.env.PORT || 10000;

// ==================================================
// GLOBAL ERROR HANDLERS (prevent silent crashes)
// ==================================================

process.on("unhandledRejection", error => {
  console.error("Unhandled rejection:", error);
});

process.on("uncaughtException", error => {
  console.error("Uncaught exception:", error);
});

// ==================================================
// CONFIGURATION
// ==================================================

const RANKS = {
  Vortex: 350,
  Nimbus: 300,
  Solstice: 250
};

const requiredEnv = [
  "DISCORD_BOT_TOKEN",
  "DISCORD_GUILD_ID",
  "DISCORD_HELPER_ROLE_ID",
  "DISCORD_APPLICATION_CHANNEL_ID",
  "DISCORD_PAYMENT_CHANNEL_ID",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "DISCORD_REDIRECT_URI",
  "SESSION_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY"
];

const missingEnv = requiredEnv.filter(name => !process.env[name]);

if (missingEnv.length) {
  console.error(
    "Missing environment variables:",
    missingEnv.join(", ")
  );
}

if (!process.env.DISCOUNT_CODE_CHANNEL_ID) {
  console.warn(
    "DISCOUNT_CODE_CHANNEL_ID is not configured. Discount listener disabled."
  );
}

const supabaseReady = Boolean(
  process.env.SUPABASE_URL &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const paymentsConfigured = Boolean(
  supabaseReady &&
  process.env.DISCORD_PAYMENT_CHANNEL_ID &&
  process.env.GCASH_NUMBER &&
  process.env.GCASH_ACCOUNT_NAME
);

const rconConfigured = Boolean(
  process.env.RCON_HOST &&
  process.env.RCON_PORT &&
  process.env.RCON_PASSWORD
);

const supabase = supabaseReady
  ? createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    )
  : null;

// ==================================================
// DISCORD BOT
// ==================================================

const bot = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

let botReady = false;

// Works on old discord.js ("ready") and new discord.js ("clientReady")
function handleBotReady() {
  if (botReady) return;
  botReady = true;
  console.log(`Discord bot logged in as ${bot.user.tag}`);
}

bot.once("clientReady", handleBotReady);
bot.once("ready", handleBotReady);

bot.on("error", error => {
  console.error("Discord bot error:", error);
});

bot.on("shardError", error => {
  console.error("Discord shard error:", error);
});

// ==================================================
// DISCOUNT CODE PARSER
// ==================================================

function parseDiscountMessage(content) {
  const codeMatch = content.match(/^CODE:\s*(.+)$/im);
  const expirationMatch = content.match(/^EXPIRATION:\s*(.+)$/im);
  const discountMatch = content.match(/^DISCOUNT:\s*(\d{1,2})%$/im);

  if (!codeMatch || !expirationMatch) {
    return null;
  }

  const code = codeMatch[1].trim().toUpperCase();
  const expirationText = expirationMatch[1].trim();

  let discountPercent = null;

  const percentCodeMatch = code.match(/^(\d{1,2})%$/);

  if (percentCodeMatch) {
    discountPercent = Number(percentCodeMatch[1]);
  } else if (discountMatch) {
    discountPercent = Number(discountMatch[1]);
  }

  if (
    !/^[A-Z0-9_-]{2,30}%?$/.test(code) &&
    !/^\d{1,2}%$/.test(code)
  ) {
    return null;
  }

  if (
    !Number.isInteger(discountPercent) ||
    discountPercent < 1 ||
    discountPercent > 90
  ) {
    return null;
  }

  const expirationDate = new Date(expirationText);

  if (
    Number.isNaN(expirationDate.getTime()) ||
    !/\b20\d{2}\b/.test(expirationText)
  ) {
    return null;
  }

  expirationDate.setUTCHours(23, 59, 59, 999);

  if (expirationDate.getTime() <= Date.now()) {
    return null;
  }

  return {
    code,
    discountPercent,
    expiresAt: expirationDate.toISOString()
  };
}

// ==================================================
// DISCOUNT CODE LISTENER
// ==================================================

bot.on("messageCreate", async message => {
  try {
    if (message.author.bot) return;

    if (!process.env.DISCOUNT_CODE_CHANNEL_ID) return;

    if (
      message.channelId !==
      process.env.DISCOUNT_CODE_CHANNEL_ID
    ) {
      return;
    }

    if (!supabaseReady) return;

    const parsed = parseDiscountMessage(message.content);

    if (!parsed) {
      console.log("Discount message ignored: invalid format.");
      return;
    }

    const { error } = await supabase
      .from("aetheris_discount_codes")
      .upsert({
        code: parsed.code,
        discount_percent: parsed.discountPercent,
        expires_at: parsed.expiresAt,
        active: true,
        created_by: message.author.id
      }, {
        onConflict: "code"
      });

    if (error) {
      console.error("Discount code save error:", error);

      await message.reply(
        "Could not save this discount code. Please check database configuration."
      );

      return;
    }

    console.log(
      `Discount code saved: ${parsed.code} (${parsed.discountPercent}%)`
    );

    await message.reply(
      `Discount code **${parsed.code}** activated successfully!\n` +
      `Discount: **${parsed.discountPercent}%**\n` +
      `Expires: **${parsed.expiresAt}**`
    );

  } catch (error) {
    console.error("Discount listener error:", error);
  }
});

// ==================================================
// EXPRESS AND SESSION
// ==================================================

app.set("trust proxy", 1);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  name: "aetheris.sid",
  secret: process.env.SESSION_SECRET || "development-only-change-this",
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// ==================================================
// WEBSITE PAGES
// ==================================================

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/application", (req, res) => {
  res.sendFile(path.join(__dirname, "application.html"));
});

app.get("/store", (req, res) => {
  res.sendFile(path.join(__dirname, "store.html"));
});

app.get("/style.css", (req, res) => {
  res.sendFile(path.join(__dirname, "style.css"));
});

app.get("/script.js", (req, res) => {
  res.sendFile(path.join(__dirname, "script.js"));
});

// ==================================================
// HELPERS
// ==================================================

function isLoggedIn(req) {
  return Boolean(req.session && req.session.user);
}

function requireLogin(req, res, next) {
  if (!isLoggedIn(req)) {
    return res.status(401).json({
      ok: false,
      error: "Please login with Discord first."
    });
  }

  next();
}

function canReview(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(
      PermissionsBitField.Flags.Administrator
    ) ||
    interaction.memberPermissions?.has(
      PermissionsBitField.Flags.ManageGuild
    )
  );
}

function safeNextPage(value) {
  const allowed = ["/", "/application", "/store"];
  return allowed.includes(value) ? value : "/";
}

function paymentsReady() {
  return paymentsConfigured && botReady && supabaseReady;
}

function rconReady() {
  return rconConfigured;
}

function validateMinecraftIgn(ign, edition) {
  const username = String(ign || "").trim();

  if (edition === "Java") {
    return /^[A-Za-z0-9_]{1,16}$/.test(username);
  }

  if (edition === "Bedrock") {
    return /^[A-Za-z0-9._]{1,16}$/.test(username);
  }

  return false;
}

// ==================================================
// FLOODGATE BEDROCK USERNAME FIX
// ==================================================

function getLuckPermsUsername(ign, edition) {
  const username = String(ign || "").trim();
  const cleanEdition = String(edition || "").trim();

  if (cleanEdition.toLowerCase() === "bedrock") {
    return username.startsWith(".")
      ? username
      : `.${username}`;
  }

  return username;
}

function getDiscordOAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: process.env.DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state
  });

  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

function normalizeCode(code) {
  return String(code || "").trim().toUpperCase();
}

function calculateDiscount(amount, percent) {
  const discountAmount =
    Math.round(amount * percent) / 100;

  const finalAmount = Math.max(
    0,
    amount - discountAmount
  );

  return {
    originalAmount: amount,
    discountPercent: percent,
    discountAmount: Number(discountAmount.toFixed(2)),
    finalAmount: Number(finalAmount.toFixed(2))
  };
}

async function getValidDiscount(code) {
  const cleanCode = normalizeCode(code);

  if (!cleanCode) {
    return {
      valid: true,
      code: null,
      discountPercent: 0
    };
  }

  const { data, error } = await supabase
    .from("aetheris_discount_codes")
    .select("code, discount_percent, expires_at, active")
    .eq("code", cleanCode)
    .eq("active", true)
    .maybeSingle();

  if (error) {
    console.error("Discount lookup error:", error);
    throw new Error("Could not verify discount code.");
  }

  if (!data) {
    return {
      valid: false,
      error: "Invalid or inactive discount code."
    };
  }

  if (new Date(data.expires_at).getTime() <= Date.now()) {
    return {
      valid: false,
      error: "This discount code has expired."
    };
  }

  const percent = Number(data.discount_percent);

  if (
    !Number.isFinite(percent) ||
    percent < 1 ||
    percent > 90
  ) {
    return {
      valid: false,
      error: "This discount code is invalid."
    };
  }

  return {
    valid: true,
    code: data.code,
    discountPercent: percent
  };
}

function getDiscordAvatar(userId, avatarHash) {
  if (avatarHash) {
    const extension = avatarHash.startsWith("a_")
      ? "gif"
      : "png";

    return `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.${extension}?size=128`;
  }

  const defaultAvatar = Number(
    (BigInt(userId) >> 22n) % 6n
  );

  return `https://cdn.discordapp.com/embed/avatars/${defaultAvatar}.png`;
}

// ==================================================
// DISCORD LOGIN
// ==================================================

app.get("/auth/discord", (req, res) => {
  if (
    !process.env.DISCORD_CLIENT_ID ||
    !process.env.DISCORD_REDIRECT_URI
  ) {
    return res.status(500).send(
      "Discord OAuth is not configured."
    );
  }

  const state = crypto.randomBytes(24).toString("hex");

  req.session.oauthState = state;
  req.session.loginRedirect = safeNextPage(req.query.next);

  req.session.save(error => {
    if (error) {
      console.error("OAuth session save error:", error);
      return res.status(500).send(
        "Could not start Discord login."
      );
    }

    res.redirect(getDiscordOAuthUrl(state));
  });
});

app.get("/auth/discord/callback", async (req, res) => {
  try {
    const { code, state, error } = req.query;

    if (error) {
      return res.status(400).send(
        "Discord authorization was cancelled."
      );
    }

    if (!code || !state || !req.session.oauthState) {
      return res.status(400).send(
        "Invalid Discord login request."
      );
    }

    const receivedState = String(state);
    const expectedState = String(req.session.oauthState);

    const validState =
      receivedState.length === expectedState.length &&
      crypto.timingSafeEqual(
        Buffer.from(receivedState),
        Buffer.from(expectedState)
      );

    if (!validState) {
      return res.status(403).send(
        "Invalid OAuth state. Please try again."
      );
    }

    const redirectTo = safeNextPage(
      req.session.loginRedirect
    );

    const tokenResponse = await fetch(
      "https://discord.com/api/oauth2/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          client_id: process.env.DISCORD_CLIENT_ID,
          client_secret: process.env.DISCORD_CLIENT_SECRET,
          grant_type: "authorization_code",
          code: String(code),
          redirect_uri: process.env.DISCORD_REDIRECT_URI
        })
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error(
        "Discord token exchange failed:",
        tokenData
      );

      return res.status(401).send(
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

    const discordUser = await userResponse.json();

    if (!userResponse.ok || !discordUser.id) {
      console.error(
        "Discord user request failed:",
        discordUser
      );

      return res.status(401).send(
        "Could not retrieve your Discord account."
      );
    }

    req.session.regenerate(sessionError => {
      if (sessionError) {
        console.error(
          "Session regeneration error:",
          sessionError
        );

        return res.status(500).send(
          "Could not create login session."
        );
      }

      req.session.user = {
        id: discordUser.id,
        username:
          discordUser.global_name || discordUser.username,
        avatar: discordUser.avatar || null
      };

      req.session.save(saveError => {
        if (saveError) {
          console.error("Session save error:", saveError);

          return res.status(500).send(
            "Could not save login session."
          );
        }

        console.log(
          `Discord login successful: ${discordUser.username} (${discordUser.id})`
        );

        res.redirect(redirectTo);
      });
    });

  } catch (error) {
    console.error(
      "Discord OAuth callback error:",
      error
    );

    res.status(500).send(
      "Discord login error. Please try again."
    );
  }
});

// ==================================================
// CURRENT USER
// ==================================================

app.get("/api/me", (req, res) => {
  if (!isLoggedIn(req)) {
    return res.json({
      loggedIn: false,
      user: null
    });
  }

  res.json({
    loggedIn: true,
    user: req.session.user
  });
});

// Compatibility endpoint used by script.js
app.get("/auth/status", (req, res) => {
  if (!isLoggedIn(req)) {
    return res.json({
      loggedIn: false,
      user: null
    });
  }

  res.json({
    loggedIn: true,
    user: req.session.user
  });
});

// ==================================================
// LOGOUT
// ==================================================

app.post("/auth/logout", (req, res) => {
  req.session.destroy(error => {
    if (error) {
      console.error("Logout error:", error);

      return res.status(500).json({
        ok: false,
        error: "Could not logout."
      });
    }

    res.clearCookie("aetheris.sid", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/"
    });

    res.json({ ok: true });
  });
});

// ==================================================
// STORE CONFIGURATION
// ==================================================

app.get("/api/store-config", requireLogin, (req, res) => {
  if (!paymentsConfigured) {
    return res.status(503).json({
      ok: false,
      error: "Store is currently unavailable."
    });
  }

  res.json({
    ok: true,
    gcashNumber: process.env.GCASH_NUMBER,
    gcashAccountName: process.env.GCASH_ACCOUNT_NAME,
    ranks: RANKS
  });
});

// ==================================================
// DISCOUNT VALIDATION
// ==================================================

app.post(
  "/api/discount/validate",
  requireLogin,
  async (req, res) => {
    try {
      if (!supabaseReady) {
        return res.status(503).json({
          ok: false,
          error: "Discount system is unavailable."
        });
      }

      const rank = String(req.body.rank || "").trim();
      const code = normalizeCode(req.body.code);

      if (!Object.prototype.hasOwnProperty.call(RANKS, rank)) {
        return res.status(400).json({
          ok: false,
          error: "Invalid rank selected."
        });
      }

      if (!code) {
        return res.status(400).json({
          ok: false,
          error: "Please enter a discount code."
        });
      }

      const discount = await getValidDiscount(code);

      if (!discount.valid) {
        return res.status(400).json({
          ok: false,
          error: discount.error
        });
      }

      const calculation = calculateDiscount(
        RANKS[rank],
        discount.discountPercent
      );

      res.json({
        ok: true,
        code: discount.code,
        ...calculation
      });

    } catch (error) {
      console.error(
        "Discount validation error:",
        error
      );

      res.status(500).json({
        ok: false,
        error: "Could not validate discount code."
      });
    }
  }
);

// ==================================================
// TOP CUSTOMERS
// ==================================================

app.get("/api/leaderboard", async (req, res) => {
  try {
    if (!supabaseReady) {
      return res.json({
        ok: true,
        customers: []
      });
    }

    const { data, error } = await supabase
      .from("aetheris_payments")
      .select(
        "discord_id, discord_username, discord_avatar, amount"
      )
      .eq("status", "approved")
      .limit(1000);

    if (error) {
      console.error("Leaderboard query error:", error);
      throw error;
    }

    const customers = new Map();

    for (const payment of data || []) {
      if (!payment.discord_id) continue;

      const id = String(payment.discord_id);

      if (!customers.has(id)) {
        customers.set(id, {
          id,
          username:
            payment.discord_username || "Aetheris Player",
          avatar: getDiscordAvatar(
            id,
            payment.discord_avatar
          ),
          totalSpent: 0
        });
      }

      const customer = customers.get(id);

      customer.totalSpent += Number(
        payment.amount || 0
      );

      if (payment.discord_avatar) {
        customer.avatar = getDiscordAvatar(
          id,
          payment.discord_avatar
        );
      }
    }

    const result = [...customers.values()]
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 3)
      .map((customer, index) => ({
        position: index + 1,
        username: customer.username,
        avatar: customer.avatar,
        totalSpent: Number(
          customer.totalSpent.toFixed(2)
        )
      }));

    res.json({
      ok: true,
      customers: result
    });

  } catch (error) {
    console.error("Leaderboard error:", error);

    res.status(500).json({
      ok: false,
      error: "Could not load Top Customers."
    });
  }
});

// ==================================================
// RECENT PAYMENTS
// ==================================================

app.get("/api/recent-payments", async (req, res) => {
  try {
    if (!supabaseReady) {
      return res.json({
        ok: true,
        payments: []
      });
    }

    const { data, error } = await supabase
      .from("aetheris_payments")
      .select(
        "discord_id, discord_username, discord_avatar, rank, created_at"
      )
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) {
      console.error(
        "Recent payments query error:",
        error
      );

      throw error;
    }

    const payments = (data || []).map(payment => ({
      username:
        payment.discord_username || "Aetheris Player",
      avatar: payment.discord_id
        ? getDiscordAvatar(
            payment.discord_id,
            payment.discord_avatar
          )
        : null,
      rank: payment.rank,
      createdAt: payment.created_at
    }));

    res.json({
      ok: true,
      payments
    });

  } catch (error) {
    console.error("Recent payments error:", error);

    res.status(500).json({
      ok: false,
      error: "Could not load Recent Payments."
    });
  }
});

// ==================================================
// RECEIPT UPLOAD
// ==================================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, callback) => {
    const allowed = [
      "image/png",
      "image/jpeg",
      "image/webp"
    ];

    if (!allowed.includes(file.mimetype)) {
      return callback(
        new Error(
          "Only PNG, JPG and WEBP images are allowed."
        )
      );
    }

    callback(null, true);
  }
});

// ==================================================
// HELPER APPLICATION SUBMISSION
// ==================================================

app.post(
  ["/api/apply", "/api/application"],
  requireLogin,
  upload.none(),
  async (req, res) => {
    try {
      if (!botReady) {
        return res.status(503).json({
          ok: false,
          error: "Discord bot is not ready."
        });
      }

      const fields = [
        "ign",
        "edition",
        "age",
        "timezone",
        "country",
        "q1", "q2", "q3", "q4", "q5",
        "q6", "q7", "q8", "q9", "q10"
      ];

      for (const field of fields) {
        if (!String(req.body[field] || "").trim()) {
          return res.status(400).json({
            ok: false,
            error: `Please complete the ${field} field.`
          });
        }
      }

      const cleanIgn = String(req.body.ign).trim();
      const edition = String(req.body.edition).trim();

      if (!["Java", "Bedrock"].includes(edition)) {
        return res.status(400).json({
          ok: false,
          error: "Please select Java or Bedrock Edition."
        });
      }

      if (!validateMinecraftIgn(cleanIgn, edition)) {
        return res.status(400).json({
          ok: false,
          error: "Invalid Minecraft username for the selected edition."
        });
      }

      const channel = await bot.channels.fetch(
        process.env.DISCORD_APPLICATION_CHANNEL_ID
      );

      if (!channel || !channel.isTextBased()) {
        throw new Error("Application channel not found.");
      }

      const user = req.session.user;

      const embed = new EmbedBuilder()
        .setColor(0x9b65ff)
        .setTitle("New Helper Application")
        .setDescription(`Applicant: <@${user.id}>`)
        .addFields(
          {
            name: "Discord",
            value: `${user.username} (${user.id})`
          },
          {
            name: "Minecraft IGN",
            value: cleanIgn,
            inline: true
          },
          {
            name: "Minecraft Edition",
            value: edition,
            inline: true
          },
          {
            name: "Age",
            value: String(req.body.age).slice(0, 1024),
            inline: true
          },
          {
            name: "Timezone",
            value: String(req.body.timezone).slice(0, 1024),
            inline: true
          },
          {
            name: "Country",
            value: String(req.body.country).slice(0, 1024),
            inline: true
          },
          {
            name: "1. Why do you want to become a Helper?",
            value: String(req.body.q1).slice(0, 1024)
          },
          {
            name: "2. What makes you suitable?",
            value: String(req.body.q2).slice(0, 1024)
          },
          {
            name: "3. Previous staff experience?",
            value: String(req.body.q3).slice(0, 1024)
          },
          {
            name: "4. How would you handle a rule-breaker?",
            value: String(req.body.q4).slice(0, 1024)
          },
          {
            name: "5. How would you handle an argument?",
            value: String(req.body.q5).slice(0, 1024)
          },
          {
            name: "6. What if a player reports a bug?",
            value: String(req.body.q6).slice(0, 1024)
          },
          {
            name: "7. How active can you be?",
            value: String(req.body.q7).slice(0, 1024)
          },
          {
            name: "8. What if another staff member breaks a rule?",
            value: String(req.body.q8).slice(0, 1024)
          },
          {
            name: "9. How would you help a new player?",
            value: String(req.body.q9).slice(0, 1024)
          },
          {
            name: "10. Anything else?",
            value: String(req.body.q10).slice(0, 1024)
          }
        )
        .setTimestamp();

      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`aetheris_approve:${user.id}`)
          .setLabel("Approve")
          .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
          .setCustomId(`aetheris_reject:${user.id}`)
          .setLabel("Reject")
          .setStyle(ButtonStyle.Danger)
      );

      await channel.send({
        embeds: [embed],
        components: [buttons]
      });

      res.json({
        ok: true,
        message: "Application submitted successfully."
      });

    } catch (error) {
      console.error(
        "Application submission error:",
        error
      );

      res.status(500).json({
        ok: false,
        error: "Could not submit application. Please try again."
      });
    }
  }
);

// ==================================================
// RANK STORE PAYMENT SUBMISSION
// ==================================================

app.post(
  "/api/payments",
  requireLogin,
  upload.single("receipt"),
  async (req, res) => {
    let insertedPayment = null;

    try {
      if (!paymentsReady()) {
        return res.status(503).json({
          ok: false,
          error: "Payment system is currently unavailable."
        });
      }

      const {
        rank,
        ign,
        reference,
        edition
      } = req.body;

      const discountCode = normalizeCode(
        req.body.discount_code
      );

      if (!Object.prototype.hasOwnProperty.call(RANKS, rank)) {
        return res.status(400).json({
          ok: false,
          error: "Invalid rank selected."
        });
      }

      if (!ign || !reference || !req.file) {
        return res.status(400).json({
          ok: false,
          error: "Please complete all payment fields and upload your receipt."
        });
      }

      const cleanIgn = String(ign).trim();
      const cleanReference = String(reference).trim();
      const cleanEdition = String(edition || "").trim();

      if (!["Java", "Bedrock"].includes(cleanEdition)) {
        return res.status(400).json({
          ok: false,
          error: "Please select Java or Bedrock Edition."
        });
      }

      if (!validateMinecraftIgn(cleanIgn, cleanEdition)) {
        return res.status(400).json({
          ok: false,
          error: "Invalid Minecraft username for the selected edition."
        });
      }

      if (cleanReference.length > 100) {
        return res.status(400).json({
          ok: false,
          error: "Invalid reference number."
        });
      }

      let discountPercent = 0;
      let savedCode = null;

      if (discountCode) {
        const discount = await getValidDiscount(discountCode);

        if (!discount.valid) {
          return res.status(400).json({
            ok: false,
            error: discount.error
          });
        }

        discountPercent = discount.discountPercent;
        savedCode = discount.code;
      }

      const calculation = calculateDiscount(
        RANKS[rank],
        discountPercent
      );

      const user = req.session.user;

      const { data, error } = await supabase
        .from("aetheris_payments")
        .insert({
          discord_id: user.id,
          discord_username: user.username,
          discord_avatar: user.avatar,
          ign: cleanIgn,
          edition: cleanEdition,
          rank,
          amount: calculation.finalAmount,
          original_amount: calculation.originalAmount,
          discount_code: savedCode,
          discount_percent: calculation.discountPercent,
          reference: cleanReference,
          status: "pending"
        })
        .select()
        .single();

      if (error) {
        if (error.code === "23505") {
          return res.status(409).json({
            ok: false,
            error: "This reference number has already been submitted."
          });
        }

        console.error(
          "Supabase payment insert error:",
          error
        );

        throw new Error("Could not save payment record.");
      }

      insertedPayment = data;

      const channel = await bot.channels.fetch(
        process.env.DISCORD_PAYMENT_CHANNEL_ID
      );

      if (!channel || !channel.isTextBased()) {
        throw new Error("Payment review channel not found.");
      }

      const extension = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp"
      }[req.file.mimetype];

      const filename = `receipt-${data.id}.${extension}`;

      const attachment = new AttachmentBuilder(
        req.file.buffer,
        { name: filename }
      );

      const embed = new EmbedBuilder()
        .setColor(0xf0b232)
        .setTitle("New Rank Payment")
        .setDescription(
          "A new payment is waiting for staff verification."
        )
        .addFields(
          {
            name: "Player",
            value: `<@${user.id}>`,
            inline: true
          },
          {
            name: "Minecraft IGN",
            value: cleanIgn,
            inline: true
          },
          {
            name: "Minecraft Edition",
            value: cleanEdition,
            inline: true
          },
          {
            name: "Rank",
            value: rank,
            inline: true
          },
          {
            name: "Original Amount",
            value: `₱${calculation.originalAmount.toFixed(2)}`,
            inline: true
          },
          {
            name: "Discount",
            value: savedCode
              ? `${savedCode} (${calculation.discountPercent}%)`
              : "None",
            inline: true
          },
          {
            name: "Final Amount",
            value: `₱${calculation.finalAmount.toFixed(2)}`,
            inline: true
          },
          {
            name: "Reference Number",
            value: cleanReference
          },
          {
            name: "Status",
            value: "Pending staff verification"
          }
        )
        .setImage(`attachment://${filename}`)
        .setTimestamp();

      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`aetheris_payment_approve:${data.id}`)
          .setLabel("Approve")
          .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
          .setCustomId(`aetheris_payment_reject:${data.id}`)
          .setLabel("Reject")
          .setStyle(ButtonStyle.Danger)
      );

      const message = await channel.send({
        embeds: [embed],
        files: [attachment],
        components: [buttons]
      });

      const { error: updateError } = await supabase
        .from("aetheris_payments")
        .update({
          discord_message_id: message.id
        })
        .eq("id", data.id);

      if (updateError) {
        console.error(
          "Payment message ID update error:",
          updateError
        );
      }

      console.log(
        `Payment submitted successfully: ${data.id}`
      );

      res.json({
        ok: true,
        message: "Payment submitted. Please wait for staff verification."
      });

    } catch (error) {
      console.error(
        "Payment submission error:",
        error
      );

      if (insertedPayment && supabase) {
        try {
          await supabase
            .from("aetheris_payments")
            .delete()
            .eq("id", insertedPayment.id)
            .eq("status", "pending");
        } catch (deleteError) {
          console.error(
            "Payment cleanup error:",
            deleteError
          );
        }
      }

      res.status(500).json({
        ok: false,
        error: "Could not submit payment. Please check with staff before trying again."
      });
    }
  }
);

// ==================================================
// LUCKPERMS / RCON - JAVA + FLOODGATE UUID FIX
// ==================================================

function cleanMinecraftOutput(value) {
  return String(value || "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/§[0-9a-fk-or]/gi, "")
    .trim();
}

function floodgateIntArrayToUUID(output) {
  const match = String(output).match(
    /\[I;\s*(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]/
  );

  if (!match) {
    throw new Error(
      "Could not retrieve Floodgate UUID. Make sure the Bedrock player is online."
    );
  }

  const hex = match.slice(1)
    .map(value =>
      (Number(value) >>> 0)
        .toString(16)
        .padStart(8, "0")
    )
    .join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32)
  ].join("-");
}

async function runLuckPerms(ign, rank, edition) {
  if (!rconReady()) {
    throw new Error("RCON is not configured.");
  }

  const cleanIgn = String(ign || "").trim();
  const cleanEdition = String(edition || "").trim();
  const isBedrock = cleanEdition.toLowerCase() === "bedrock";
  const cleanRank = String(rank || "").trim().toLowerCase();

  if (!validateMinecraftIgn(cleanIgn, cleanEdition)) {
    throw new Error("Invalid Minecraft username or edition.");
  }

  const validRanks = [
    ...Object.keys(RANKS).map(value => value.toLowerCase()),
    "helper"
  ];

  if (!validRanks.includes(cleanRank)) {
    throw new Error("Invalid rank.");
  }

  const target = getLuckPermsUsername(cleanIgn, cleanEdition);

  const rcon = await Rcon.connect({
    host: process.env.RCON_HOST,
    port: Number(process.env.RCON_PORT),
    password: process.env.RCON_PASSWORD
  });

  try {
    let luckPermsTarget = target;

    if (isBedrock) {
      const uuidResponse = await rcon.send(
        `minecraft:execute as ${target} run data get entity @s UUID`
      );

      luckPermsTarget = floodgateIntArrayToUUID(uuidResponse);

      console.log(`Floodgate UUID resolved for ${target}: ${luckPermsTarget}`);
    }

    const setResponse = await rcon.send(
      `lp user ${luckPermsTarget} parent set ${cleanRank}`
    );

    console.log("LuckPerms set response:", JSON.stringify(setResponse));

    const verifyResponse = await rcon.send(
      `lp user ${luckPermsTarget} info`
    );

    const cleanResponse = cleanMinecraftOutput(verifyResponse);

    console.log("LuckPerms verification:", JSON.stringify(cleanResponse));

    const parentSection =
      cleanResponse.split(/Parent Groups:/i)[1]
        ?.split(/Contextual Data:/i)[0] || "";

    const groupPattern = new RegExp(
      `(^|[^a-z0-9_-])${cleanRank}([^a-z0-9_-]|$)`,
      "i"
    );

    if (!groupPattern.test(parentSection)) {
      throw new Error(
        `Could not verify ${cleanRank}. Target: ${luckPermsTarget}. Response: ${cleanResponse || "EMPTY RCON RESPONSE"}`
      );
    }

    return {
      success: true,
      target: luckPermsTarget,
      username: target,
      edition: cleanEdition,
      rank: cleanRank,
      setResponse: cleanMinecraftOutput(setResponse),
      verifyResponse: cleanResponse
    };

  } finally {
    await rcon.end();
  }
}

// ==================================================
// PAYMENT APPROVAL / REJECTION
// ==================================================

async function handlePaymentDecision(
  interaction,
  action,
  paymentId
) {
  if (!canReview(interaction)) {
    return interaction.followUp({
      content: "You do not have permission to review payments.",
      ephemeral: true
    });
  }

  try {
    if (!supabaseReady) {
      return interaction.followUp({
        content: "Payment database is unavailable.",
        ephemeral: true
      });
    }

    const { data: payment, error } = await supabase
      .from("aetheris_payments")
      .select("*")
      .eq("id", paymentId)
      .maybeSingle();

    if (error) {
      console.error("Payment lookup error:", error);
      throw new Error("Could not retrieve payment record.");
    }

    if (!payment) {
      return interaction.followUp({
        content: "Payment record not found.",
        ephemeral: true
      });
    }

    if (payment.status !== "pending") {
      return interaction.followUp({
        content: `This payment has already been reviewed. Status: ${payment.status}`,
        ephemeral: true
      });
    }

    // REJECT PAYMENT
    if (action === "reject") {
      const { data: updated, error: updateError } =
        await supabase
          .from("aetheris_payments")
          .update({
            status: "rejected",
            reviewed_by: interaction.user.id,
            reviewed_at: new Date().toISOString()
          })
          .eq("id", paymentId)
          .eq("status", "pending")
          .select("id");

      if (updateError) {
        console.error("Payment rejection error:", updateError);
        throw new Error("Could not update payment status.");
      }

      if (!updated || updated.length === 0) {
        return interaction.followUp({
          content: "This payment is already being reviewed or processed.",
          ephemeral: true
        });
      }

      await interaction.message.edit({
        content: `Payment rejected by ${interaction.user.tag}.`,
        components: []
      });

      return interaction.followUp({
        content: "Payment rejected successfully.",
        ephemeral: true
      });
    }

    // APPROVE PAYMENT
    if (action !== "approve") {
      return interaction.followUp({
        content: "Invalid payment action.",
        ephemeral: true
      });
    }

    if (!rconReady()) {
      return interaction.followUp({
        content: "RCON is not configured. No rank was assigned.",
        ephemeral: true
      });
    }

    // Claim payment to prevent duplicate approvals.
    const { data: claimed, error: claimError } =
      await supabase
        .from("aetheris_payments")
        .update({
          status: "processing"
        })
        .eq("id", paymentId)
        .eq("status", "pending")
        .select("id");

    if (claimError) {
      console.error("Payment claim error:", claimError);
      throw new Error("Could not claim payment for processing.");
    }

    if (!claimed || claimed.length === 0) {
      return interaction.followUp({
        content: "This payment is already being reviewed or processed.",
        ephemeral: true
      });
    }

    // Assign and verify LuckPerms rank.
    const result = await runLuckPerms(
      payment.ign,
      payment.rank,
      payment.edition
    );

    if (!result || !result.success) {
      throw new Error("LuckPerms rank assignment was not verified.");
    }

    // Only mark approved after successful verification.
    const { data: updated, error: updateError } =
      await supabase
        .from("aetheris_payments")
        .update({
          status: "approved",
          reviewed_by: interaction.user.id,
          reviewed_at: new Date().toISOString(),
          rcon_response: JSON.stringify(result)
        })
        .eq("id", paymentId)
        .eq("status", "processing")
        .select("id");

    if (updateError) {
      console.error("Payment approval DB error:", updateError);
      throw new Error(
        "Rank assignment was verified, but the payment database update failed."
      );
    }

    if (!updated || updated.length === 0) {
      throw new Error(
        "Rank assignment was verified, but payment status could not be updated."
      );
    }

    await interaction.message.edit({
      content:
        `Payment approved by ${interaction.user.tag}.\n` +
        `Player: ${payment.ign}\n` +
        `Rank: ${payment.rank}\n` +
        `Edition: ${payment.edition}`,
      components: []
    });

    await interaction.followUp({
      content:
        `Payment approved! Verified ${payment.rank} rank for ${result.target} (${payment.edition}).`,
      ephemeral: true
    });

    console.log(
      `Payment approved: ${paymentId} | ${payment.ign} | ${payment.rank}`
    );

  } catch (error) {
    console.error("Payment decision error:", error);

    // Put the payment back to "pending" so staff can press Approve again.
    try {
      await supabase
        .from("aetheris_payments")
        .update({
          status: "pending",
          rcon_response: `Verification error: ${String(error.message || error)}`
        })
        .eq("id", paymentId)
        .eq("status", "processing");
    } catch (dbError) {
      console.error("Payment error recording failed:", dbError);
    }

    await interaction.followUp({
      content:
        `Payment could not be completed: ${String(error.message || error)}\n` +
        "The payment was returned to pending. Check LuckPerms before pressing Approve again.",
      ephemeral: true
    }).catch(replyError => {
      console.error("Discord follow-up error:", replyError);
    });
  }
}

// ==================================================
// HELPER APPROVAL / REJECTION
// ==================================================

async function handleHelperDecision(
  interaction,
  action,
  discordId,
  ign,
  edition
) {
  if (!canReview(interaction)) {
    return interaction.followUp({
      content: "You do not have permission to review applications.",
      ephemeral: true
    });
  }

  // REJECT HELPER APPLICATION
  if (action === "reject") {
    await interaction.message.edit({
      content: `Helper application rejected by ${interaction.user.tag}.`,
      components: []
    });

    return interaction.followUp({
      content: "Helper application rejected.",
      ephemeral: true
    });
  }

  try {
    if (!ign || !["Java", "Bedrock"].includes(edition)) {
      throw new Error("Minecraft IGN or edition is missing.");
    }

    // Assign Minecraft Helper rank.
    const result = await runLuckPerms(
      ign,
      "helper",
      edition
    );

    // Assign Discord Helper role.
    const guild = await bot.guilds.fetch(
      process.env.DISCORD_GUILD_ID
    );

    const member = await guild.members.fetch(discordId);

    await member.roles.add(
      process.env.DISCORD_HELPER_ROLE_ID,
      `Helper application approved by ${interaction.user.tag}`
    );

    await interaction.message.edit({
      content:
        `Helper application approved by ${interaction.user.tag}.\n` +
        `Minecraft IGN: ${ign}\n` +
        `Edition: ${edition}\n` +
        `Minecraft Helper rank and Discord Helper role assigned to <@${discordId}>.`,
      components: []
    });

    await interaction.followUp({
      content:
        `Helper application approved. Verified Minecraft Helper group for ${result.target}, and Discord Helper role assigned.`,
      ephemeral: true
    });

  } catch (error) {
    console.error("Helper approval error:", error);

    await interaction.followUp({
      content:
        `Could not complete Helper approval: ${String(error.message || error)}. Check LuckPerms, Floodgate, bot permissions and role hierarchy.`,
      ephemeral: true
    }).catch(replyError => {
      console.error("Discord follow-up error:", replyError);
    });
  }
}

// ==================================================
// DISCORD BUTTON HANDLER
// ==================================================

bot.on("interactionCreate", async interaction => {
  if (!interaction.isButton()) return;

  console.log("DISCORD INTERACTION RECEIVED:", {
    customId: interaction.customId,
    user: interaction.user?.tag
  });

  const [customId, targetId] =
    interaction.customId.split(":");

  const isPaymentButton = [
    "aetheris_payment_approve",
    "aetheris_payment_reject"
  ].includes(customId);

  const isHelperButton = [
    "aetheris_approve",
    "aetheris_reject"
  ].includes(customId);

  // Ignore unrelated buttons.
  if (!isPaymentButton && !isHelperButton) return;

  // ACKNOWLEDGE THE BUTTON IMMEDIATELY.
  // This must happen before database or RCON requests.
  try {
    await interaction.deferUpdate();
  } catch (error) {
    console.error("Discord button acknowledgment failed:", error);
    return;
  }

  try {
    if (!targetId) {
      return interaction.followUp({
        content: "Invalid button data.",
        ephemeral: true
      });
    }

    if (isPaymentButton) {
      if (!supabaseReady) {
        return interaction.followUp({
          content: "Payment database is unavailable.",
          ephemeral: true
        });
      }

      const action =
        customId === "aetheris_payment_approve"
          ? "approve"
          : "reject";

      await handlePaymentDecision(
        interaction,
        action,
        targetId
      );

      return;
    }

    if (isHelperButton) {
      const action =
        customId === "aetheris_approve"
          ? "approve"
          : "reject";

      const fields =
        interaction.message.embeds[0]?.fields || [];

      const ign = fields.find(
        field => field.name === "Minecraft IGN"
      )?.value;

      const edition = fields.find(
        field => field.name === "Minecraft Edition"
      )?.value;

      await handleHelperDecision(
        interaction,
        action,
        targetId,
        ign,
        edition
      );

      return;
    }

  } catch (error) {
    console.error("Discord interaction error:", error);

    await interaction.followUp({
      content:
        "Could not process this decision. Check the server logs and bot permissions.",
      ephemeral: true
    }).catch(replyError => {
      console.error("Discord error reply failed:", replyError);
    });
  }
});

// ==================================================
// MULTER ERROR HANDLER
// ==================================================

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      ok: false,
      error:
        error.code === "LIMIT_FILE_SIZE"
          ? "Receipt must not exceed 5 MB."
          : "Invalid file upload."
    });
  }

  if (error) {
    console.error("Request error:", error);

    return res.status(400).json({
      ok: false,
      error: error.message || "Request error."
    });
  }

  next();
});

// ==================================================
// HEALTH CHECK
// ==================================================

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    botReady,
    paymentsConfigured,
    rconConfigured,
    supabaseReady,
    discountChannelConfigured: Boolean(
      process.env.DISCOUNT_CODE_CHANNEL_ID
    )
  });
});

// ==================================================
// START SERVER
// ==================================================

app.listen(PORT, () => {
  console.log(
    `Aetheris application website running on port ${PORT}`
  );
});

if (process.env.DISCORD_BOT_TOKEN) {
  bot.login(process.env.DISCORD_BOT_TOKEN).catch(error => {
    console.error(
      "Discord bot login failed:",
      error
    );
  });
}
