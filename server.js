const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET_KEY = 'game_video_studio_secret_key';
const DB_FILE = './database.json';

app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.use('/api/videos', express.static('uploads'));

const defaultData = {
  users: [],
  checkins: [],
  videos: [],
  game_urls: [],
  announcements: [],
  chat_messages: [],
  discussions: []
};

function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2));
    return defaultData;
  }
  try {
    const data = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(data);
  } catch {
    return defaultData;
  }
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = './uploads';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ storage: storage });

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: '需要登录' });
  }
  
  jwt.verify(token, SECRET_KEY, (err, user) => {
    if (err) {
      return res.status(403).json({ message: '无效的token' });
    }
    req.user = user;
    next();
  });
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: '需要管理员权限' });
  }
  next();
}

const INVITATION_CODE = '170330';

app.post('/api/register', async (req, res) => {
  const { username, password, invitationCode } = req.body;
  
  if (!username || !password || !invitationCode) {
    return res.status(400).json({ message: '用户名、密码和邀请码不能为空' });
  }
  
  if (invitationCode !== INVITATION_CODE) {
    return res.status(400).json({ message: '邀请码不正确' });
  }
  
  const db = readDb();
  
  const existingUser = db.users.find(u => u.username === username);
  if (existingUser) {
    return res.status(500).json({ message: '用户名已存在' });
  }
  
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const newUser = {
      id: uuidv4(),
      username,
      password: hashedPassword,
      role: 'member',
      created_at: new Date().toISOString()
    };
    
    db.users.push(newUser);
    writeDb(db);
    
    res.status(201).json({ message: '注册成功', userId: newUser.id });
  } catch (err) {
    res.status(500).json({ message: '服务器错误' });
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  
  const db = readDb();
  
  const user = db.users.find(u => u.username === username);
  
  if (!user) {
    return res.status(401).json({ message: '用户名或密码错误' });
  }
  
  try {
    if (await bcrypt.compare(password, user.password)) {
      const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, SECRET_KEY, { expiresIn: '24h' });
      res.json({ message: '登录成功', token, user: { id: user.id, username: user.username, role: user.role } });
    } else {
      res.status(401).json({ message: '用户名或密码错误' });
    }
  } catch (err) {
    res.status(500).json({ message: '服务器错误' });
  }
});

app.post('/api/checkin', authenticateToken, (req, res) => {
  const userId = req.user.id;
  
  const db = readDb();
  
  const today = new Date().toISOString().split('T')[0];
  const todayCheckin = db.checkins.find(c => c.user_id === userId && c.checkin_time.startsWith(today));
  
  if (todayCheckin) {
    return res.status(400).json({ message: '今天已经打过卡了' });
  }
  
  const newCheckin = {
    id: uuidv4(),
    user_id: userId,
    checkin_time: new Date().toISOString(),
    status: 'checked_in'
  };
  
  db.checkins.push(newCheckin);
  writeDb(db);
  
  res.json({ message: '打卡成功', checkinId: newCheckin.id });
});

app.get('/api/checkins', authenticateToken, (req, res) => {
  const userId = req.user.id;
  
  const db = readDb();
  
  const userCheckins = db.checkins
    .filter(c => c.user_id === userId)
    .sort((a, b) => new Date(b.checkin_time) - new Date(a.checkin_time));
  
  res.json(userCheckins);
});

app.post('/api/upload', authenticateToken, upload.single('video'), (req, res) => {
  const { title, game_name, game } = req.body;
  
  if (!req.file) {
    return res.status(400).json({ message: '请选择视频文件' });
  }
  
  const db = readDb();
  
  const newVideo = {
    id: uuidv4(),
    user_id: req.user.id,
    title,
    filename: req.file.filename,
    game_name: game_name || game || '',
    upload_time: new Date().toISOString(),
    status: 'uploaded'
  };
  
  db.videos.push(newVideo);
  writeDb(db);
  
  res.json({ message: '上传成功', videoId: newVideo.id });
});

app.get('/api/videos', authenticateToken, (req, res) => {
  const userId = req.user.id;
  
  const db = readDb();
  
  const userVideos = db.videos
    .filter(v => v.user_id === userId)
    .sort((a, b) => new Date(b.upload_time) - new Date(a.upload_time));
  
  res.json(userVideos);
});

app.delete('/api/videos/:id', authenticateToken, (req, res) => {
  const videoId = req.params.id;
  
  const db = readDb();
  
  const videoIndex = db.videos.findIndex(v => v.id === videoId && v.user_id === req.user.id);
  
  if (videoIndex === -1) {
    return res.status(404).json({ message: '视频不存在' });
  }
  
  const video = db.videos[videoIndex];
  fs.unlinkSync(`./uploads/${video.filename}`);
  
  db.videos.splice(videoIndex, 1);
  writeDb(db);
  
  res.json({ message: '删除成功' });
});

app.post('/api/game-urls', authenticateToken, requireAdmin, (req, res) => {
  const { game_name, url, platform, description } = req.body;
  
  if (!game_name || !url) {
    return res.status(400).json({ message: '游戏名称和网址不能为空' });
  }
  
  const db = readDb();
  
  const newUrl = {
    id: uuidv4(),
    game_name,
    url,
    platform: platform || '',
    description: description || '',
    added_by: req.user.id,
    added_time: new Date().toISOString()
  };
  
  db.game_urls.push(newUrl);
  writeDb(db);
  
  res.json({ message: '添加成功', urlId: newUrl.id });
});

app.get('/api/game-urls', authenticateToken, (req, res) => {
  const db = readDb();
  
  const urlsWithUser = db.game_urls.map(url => {
    const user = db.users.find(u => u.id === url.added_by);
    return {
      ...url,
      username: user ? user.username : '未知'
    };
  }).sort((a, b) => new Date(b.added_time) - new Date(a.added_time));
  
  res.json(urlsWithUser);
});

app.delete('/api/game-urls/:id', authenticateToken, requireAdmin, (req, res) => {
  const urlId = req.params.id;
  
  const db = readDb();
  
  const urlIndex = db.game_urls.findIndex(u => u.id === urlId);
  
  if (urlIndex === -1) {
    return res.status(404).json({ message: '游戏网址不存在' });
  }
  
  db.game_urls.splice(urlIndex, 1);
  writeDb(db);
  
  res.json({ message: '删除成功' });
});

app.get('/api/checkin-stats', authenticateToken, (req, res) => {
  const userId = req.user.id;
  
  const db = readDb();
  
  const last30Days = [];
  for (let i = 29; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    last30Days.push(date.toISOString().split('T')[0]);
  }
  
  const userCheckins = db.checkins.filter(c => c.user_id === userId);
  const checkinMap = {};
  
  userCheckins.forEach(checkin => {
    const date = checkin.checkin_time.split('T')[0];
    checkinMap[date] = true;
  });
  
  const stats = last30Days.map(date => ({
    date,
    checkedIn: checkinMap[date] || false
  }));
  
  res.json(stats);
});

app.get('/api/users', authenticateToken, (req, res) => {
  const db = readDb();
  
  const users = db.users.map(u => ({
    id: u.id,
    username: u.username,
    role: u.role,
    created_at: u.created_at
  }));
  
  res.json(users);
});

app.put('/api/users/:id/role', authenticateToken, requireAdmin, (req, res) => {
  const userId = req.params.id;
  const { role } = req.body;
  
  const db = readDb();
  
  const userIndex = db.users.findIndex(u => u.id === userId);
  
  if (userIndex === -1) {
    return res.status(404).json({ message: '用户不存在' });
  }
  
  db.users[userIndex].role = role;
  writeDb(db);
  
  res.json({ message: '角色更新成功' });
});

app.delete('/api/users/:id', authenticateToken, requireAdmin, (req, res) => {
  const userId = req.params.id;
  
  if (userId === req.user.id) {
    return res.status(400).json({ message: '不能删除自己' });
  }
  
  const db = readDb();
  
  const userIndex = db.users.findIndex(u => u.id === userId);
  
  if (userIndex === -1) {
    return res.status(404).json({ message: '用户不存在' });
  }
  
  const user = db.users[userIndex];
  
  db.videos = db.videos.filter(v => v.user_id !== userId);
  db.checkins = db.checkins.filter(c => c.user_id !== userId);
  db.game_urls = db.game_urls.filter(g => g.added_by !== userId);
  
  if (db.discussions) {
    db.discussions = db.discussions.filter(d => d.user_id !== userId);
    db.discussions.forEach(d => {
      if (d.replies) {
        d.replies = d.replies.filter(r => r.user_id !== userId);
      }
    });
  }
  
  if (db.chat_messages) {
    db.chat_messages = db.chat_messages.filter(m => m.user_id !== userId);
  }
  
  db.users.splice(userIndex, 1);
  
  writeDb(db);
  
  res.json({ message: '用户删除成功' });
});

app.get('/api/discussions', authenticateToken, (req, res) => {
  const db = readDb();
  const discussions = db.discussions || [];
  
  const discussionsWithUser = discussions.map(d => {
    const user = db.users.find(u => u.id === d.user_id);
    const repliesWithUser = (d.replies || []).map(r => {
      const replyUser = db.users.find(u => u.id === r.user_id);
      return { ...r, username: replyUser ? replyUser.username : '未知用户' };
    });
    return { 
      ...d, 
      username: user ? user.username : '未知用户',
      replies: repliesWithUser 
    };
  });
  
  res.json(discussionsWithUser);
});

app.post('/api/discussions', authenticateToken, (req, res) => {
  const { content } = req.body;
  
  if (!content || content.trim() === '') {
    return res.status(400).json({ message: '内容不能为空' });
  }
  
  const db = readDb();
  
  if (!db.discussions) {
    db.discussions = [];
  }
  
  const newDiscussion = {
    id: uuidv4(),
    user_id: req.user.id,
    content: content.trim(),
    likes: 0,
    created_at: new Date().toISOString(),
    replies: []
  };
  
  db.discussions.push(newDiscussion);
  writeDb(db);
  
  res.json({ message: '发布成功', discussion: newDiscussion });
});

app.post('/api/discussions/:id/replies', authenticateToken, (req, res) => {
  const discussionId = req.params.id;
  const { content } = req.body;
  
  if (!content || content.trim() === '') {
    return res.status(400).json({ message: '回复内容不能为空' });
  }
  
  const db = readDb();
  const discussions = db.discussions || [];
  const discussionIndex = discussions.findIndex(d => d.id === discussionId);
  
  if (discussionIndex === -1) {
    return res.status(404).json({ message: '讨论不存在' });
  }
  
  const newReply = {
    id: uuidv4(),
    user_id: req.user.id,
    content: content.trim(),
    created_at: new Date().toISOString()
  };
  
  discussions[discussionIndex].replies = discussions[discussionIndex].replies || [];
  discussions[discussionIndex].replies.push(newReply);
  writeDb(db);
  
  res.json({ message: '回复成功', reply: newReply });
});

app.post('/api/discussions/:id/like', authenticateToken, (req, res) => {
  const discussionId = req.params.id;
  
  const db = readDb();
  const discussions = db.discussions || [];
  const discussionIndex = discussions.findIndex(d => d.id === discussionId);
  
  if (discussionIndex === -1) {
    return res.status(404).json({ message: '讨论不存在' });
  }
  
  discussions[discussionIndex].likes = (discussions[discussionIndex].likes || 0) + 1;
  writeDb(db);
  
  res.json({ message: '点赞成功' });
});

app.get('/api/chat/messages', authenticateToken, (req, res) => {
  const db = readDb();
  const messages = db.chat_messages || [];
  
  const messagesWithUser = messages.map(m => {
    const user = db.users.find(u => u.id === m.user_id);
    return {
      ...m,
      username: user ? user.username : '未知用户'
    };
  });
  
  res.json(messagesWithUser);
});

app.post('/api/chat/messages', authenticateToken, (req, res) => {
  const { content } = req.body;
  
  if (!content || content.trim() === '') {
    return res.status(400).json({ message: '消息内容不能为空' });
  }
  
  const db = readDb();
  
  if (!db.chat_messages) {
    db.chat_messages = [];
  }
  
  const newMessage = {
    id: uuidv4(),
    user_id: req.user.id,
    content: content.trim(),
    created_at: new Date().toISOString()
  };
  
  db.chat_messages.push(newMessage);
  writeDb(db);
  
  const user = db.users.find(u => u.id === req.user.id);
  res.json({ 
    message: '发送成功', 
    message: { ...newMessage, username: user ? user.username : '未知用户' } 
  });
});

app.get('/api/announcements', authenticateToken, (req, res) => {
  const db = readDb();
  const announcements = db.announcements || [];
  res.json(announcements);
});

app.post('/api/announcements', authenticateToken, requireAdmin, (req, res) => {
  const { content } = req.body;
  
  if (!content || content.trim() === '') {
    return res.status(400).json({ message: '公告内容不能为空' });
  }
  
  const db = readDb();
  
  if (!db.announcements) {
    db.announcements = [];
  }
  
  const newAnnouncement = {
    id: uuidv4(),
    content: content.trim(),
    created_at: new Date().toISOString(),
    created_by: req.user.id
  };
  
  db.announcements.unshift(newAnnouncement);
  writeDb(db);
  
  res.json({ message: '公告发布成功', announcement: newAnnouncement });
});

app.delete('/api/announcements/:id', authenticateToken, requireAdmin, (req, res) => {
  const announcementId = req.params.id;
  
  const db = readDb();
  const announcementIndex = db.announcements.findIndex(a => a.id === announcementId);
  
  if (announcementIndex === -1) {
    return res.status(404).json({ message: '公告不存在' });
  }
  
  db.announcements.splice(announcementIndex, 1);
  writeDb(db);
  
  res.json({ message: '公告删除成功' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
