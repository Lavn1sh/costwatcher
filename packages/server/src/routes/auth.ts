import { Router } from 'express';
import { AuthService } from '../services/auth.service';
import { requireAuth } from '../middleware/auth';

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const data = await AuthService.login(email, password);
    res.json({ data });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(401).json({ error: error.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, orgName } = req.body;
    if (!name || !email || !password || !orgName) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const data = await AuthService.register(name, email, password, orgName);
    res.status(201).json({ data });
  } catch (error: any) {
    console.error('Registration error:', error);
    res.status(400).json({ error: error.message });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ data: { user: req.user } });
});

export default router;
