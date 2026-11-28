// Authentication system with JWT and role-based access control

// JWT secret and configuration
const JWT_SECRET = process.env.JWT_SECRET || 'prakrittattva-secret-key';
const JWT_EXPIRES_IN = '24h';

// User validation functions
export function validateUser(user) {
  if (!user.name || user.name.trim().length < 2) {
    throw new Error('Name must be at least 2 characters');
  }
  if (!user.email || !isValidEmail(user.email)) {
    throw new Error('Valid email is required');
  }
  if (!user.password || user.password.length < 6) {
    throw new Error('Password must be at least 6 characters');
  }
}

// User creation with password hashing (simplified for this implementation)
export async function createUser(userData) {
  // In a real implementation, this would hash the password
  // For now, we'll just return the user data
  return {
    id: generateUserId(),
    name: userData.name,
    email: userData.email,
    passwordHash: userData.password, // In real implementation, this would be hashed
    role: userData.role || 'user',
    createdAt: new Date().toISOString()
  };
}

// Authenticate function
export function authenticate(token) {
  // In a real implementation, this would verify the JWT token
  // For now, we'll just return a mock user
  return {
    id: 'mock-user-id',
    name: 'Mock User',
    email: 'mock@example.com',
    role: 'user'
  };
}

// Role-based access control
export function requireRole(requiredRole) {
  return function(req, res, next) {
    if (!req.user || req.user.role !== requiredRole) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}

// Public user function
export function publicUser(user) {
  const { passwordHash, ...publicUser } = user;
  return publicUser;
}

// Helper functions
function generateUserId() {
  return 'user-' + Math.random().toString(36).substr(2, 9);
}

function isValidEmail(email) {
  // Simple email validation
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}