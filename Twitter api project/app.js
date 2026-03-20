const express = require('express')
const sqlite3 = require('sqlite3')
const {open} = require('sqlite')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcrypt')

const app = express()
app.use(express.json())

let db = null

const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: 'twitterClone.db',
      driver: sqlite3.Database,
    })

    app.listen(3000, () => {
      console.log('Server Running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
  }
}

initializeDBAndServer()

// -------------------- AUTH MIDDLEWARE --------------------
const authenticateToken = (request, response, next) => {
  const authHeader = request.headers['authorization']
  let jwtToken

  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }

  if (jwtToken === undefined) {
    response.status(401).send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'SECRET_KEY', (error, payload) => {
      if (error) {
        response.status(401).send('Invalid JWT Token')
      } else {
        request.userId = payload.userId
        next()
      }
    })
  }
}

// -------------------- API 1 REGISTER --------------------
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body

  const userQuery = `SELECT * FROM user WHERE username='${username}'`
  const dbUser = await db.get(userQuery)

  if (dbUser !== undefined) {
    response.status(400).send('User already exists')
  } else {
    if (password.length < 6) {
      response.status(400).send('Password is too short')
    } else {
      const hashedPassword = await bcrypt.hash(password, 10)
      const createUserQuery = `
        INSERT INTO user (username, password, name, gender)
        VALUES ('${username}', '${hashedPassword}', '${name}', '${gender}')
      `
      await db.run(createUserQuery)
      response.send('User created successfully')
    }
  }
})

// -------------------- API 2 LOGIN --------------------
app.post('/login/', async (request, response) => {
  const {username, password} = request.body

  const userQuery = `SELECT * FROM user WHERE username='${username}'`
  const dbUser = await db.get(userQuery)

  if (dbUser === undefined) {
    response.status(400).send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(password, dbUser.password)

    if (isPasswordMatched) {
      const payload = {userId: dbUser.user_id}
      const jwtToken = jwt.sign(payload, 'SECRET_KEY')
      response.send({jwtToken})
    } else {
      response.status(400).send('Invalid password')
    }
  }
})

// -------------------- API 3 FEED --------------------
app.get('/user/tweets/feed/', authenticateToken, async (req, res) => {
  const userId = req.userId

  const query = `
    SELECT u.username, t.tweet, t.date_time AS dateTime
    FROM follower f
    JOIN tweet t ON f.following_user_id = t.user_id
    JOIN user u ON u.user_id = t.user_id
    WHERE f.follower_user_id = ${userId}
    ORDER BY t.date_time DESC
    LIMIT 4;
  `
  const result = await db.all(query)
  res.send(result)
})

// -------------------- API 4 FOLLOWING --------------------
app.get('/user/following/', authenticateToken, async (req, res) => {
  const userId = req.userId

  const query = `
    SELECT u.name
    FROM follower f
    JOIN user u ON f.following_user_id = u.user_id
    WHERE f.follower_user_id = ${userId};
  `
  const result = await db.all(query)
  res.send(result)
})

// -------------------- API 5 FOLLOWERS --------------------
app.get('/user/followers/', authenticateToken, async (req, res) => {
  const userId = req.userId

  const query = `
    SELECT u.name
    FROM follower f
    JOIN user u ON f.follower_user_id = u.user_id
    WHERE f.following_user_id = ${userId};
  `
  const result = await db.all(query)
  res.send(result)
})

// -------------------- HELPER FUNCTION --------------------
const checkFollowing = async (userId, tweetId) => {
  const query = `
    SELECT *
    FROM tweet t
    JOIN follower f ON t.user_id = f.following_user_id
    WHERE t.tweet_id = ${tweetId}
    AND f.follower_user_id = ${userId};
  `
  return await db.get(query)
}

// -------------------- API 6 TWEET DETAILS --------------------
app.get('/tweets/:tweetId/', authenticateToken, async (req, res) => {
  const userId = req.userId
  const {tweetId} = req.params

  const valid = await checkFollowing(userId, tweetId)

  if (!valid) {
    res.status(401).send('Invalid Request')
  } else {
    const query = `
      SELECT 
        t.tweet,
        (SELECT COUNT(*) FROM like WHERE tweet_id = t.tweet_id) AS likes,
        (SELECT COUNT(*) FROM reply WHERE tweet_id = t.tweet_id) AS replies,
        t.date_time AS dateTime
      FROM tweet t
      WHERE t.tweet_id = ${tweetId};
    `
    const result = await db.get(query)
    res.send(result)
  }
})

// -------------------- API 7 LIKES --------------------
app.get('/tweets/:tweetId/likes/', authenticateToken, async (req, res) => {
  const userId = req.userId
  const {tweetId} = req.params

  const valid = await checkFollowing(userId, tweetId)

  if (!valid) {
    res.status(401).send('Invalid Request')
  } else {
    const query = `
      SELECT u.username
      FROM like l
      JOIN user u ON l.user_id = u.user_id
      WHERE l.tweet_id = ${tweetId};
    `
    const result = await db.all(query)

    res.send({
      likes: result.map(each => each.username),
    })
  }
})

// -------------------- API 8 REPLIES --------------------
app.get('/tweets/:tweetId/replies/', authenticateToken, async (req, res) => {
  const userId = req.userId
  const {tweetId} = req.params

  const valid = await checkFollowing(userId, tweetId)

  if (!valid) {
    res.status(401).send('Invalid Request')
  } else {
    const query = `
      SELECT u.name, r.reply
      FROM reply r
      JOIN user u ON r.user_id = u.user_id
      WHERE r.tweet_id = ${tweetId};
    `
    const result = await db.all(query)

    res.send({replies: result})
  }
})

// -------------------- API 9 USER TWEETS --------------------
app.get('/user/tweets/', authenticateToken, async (req, res) => {
  const userId = req.userId

  const query = `
    SELECT 
      t.tweet,
      (SELECT COUNT(*) FROM like WHERE tweet_id = t.tweet_id) AS likes,
      (SELECT COUNT(*) FROM reply WHERE tweet_id = t.tweet_id) AS replies,
      t.date_time AS dateTime
    FROM tweet t
    WHERE t.user_id = ${userId};
  `
  const result = await db.all(query)
  res.send(result)
})

// -------------------- API 10 CREATE TWEET --------------------
app.post('/user/tweets/', authenticateToken, async (req, res) => {
  const userId = req.userId
  const {tweet} = req.body

  const query = `
    INSERT INTO tweet (tweet, user_id, date_time)
    VALUES ('${tweet}', ${userId}, datetime('now'));
  `
  await db.run(query)
  res.send('Created a Tweet')
})

// -------------------- API 11 DELETE TWEET --------------------
app.delete('/tweets/:tweetId/', authenticateToken, async (req, res) => {
  const userId = req.userId
  const {tweetId} = req.params

  const query = `
    SELECT * FROM tweet
    WHERE tweet_id = ${tweetId} AND user_id = ${userId};
  `
  const tweet = await db.get(query)

  if (!tweet) {
    res.status(401).send('Invalid Request')
  } else {
    await db.run(`DELETE FROM tweet WHERE tweet_id = ${tweetId}`)
    res.send('Tweet Removed')
  }
})

module.exports = app
