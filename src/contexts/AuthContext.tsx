import React, { createContext, useContext, useState, useEffect } from 'react';
import { 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  User as FirebaseUser
} from 'firebase/auth';
import { auth } from '../firebase';
import { validatePassword, validateEmail, sanitizeInput } from '@/lib/security';

type User = {
  id: string;
  name: string;
  email: string;
  points: number;
  level: number;
  badges: string[];
  streak: number;
};

type AuthContextType = {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser: FirebaseUser | null) => {
      if (firebaseUser) {
        setUser({
          id: firebaseUser.uid,
          name: firebaseUser.displayName || 'User',
          email: firebaseUser.email || '',
          points: 0,
          level: 1,
          badges: [],
          streak: 0
        });
      } else {
        setUser(null);
      }
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const login = async (email: string, password: string) => {
    const sanitizedEmail = sanitizeInput(email).toLowerCase();
    const sanitizedPassword = sanitizeInput(password);
    
    if (!validateEmail(sanitizedEmail)) {
      throw new Error('Invalid email format');
    }
    
    await signInWithEmailAndPassword(auth, sanitizedEmail, sanitizedPassword);
  };

  const signup = async (name: string, email: string, password: string) => {
    const sanitizedName = sanitizeInput(name);
    const sanitizedEmail = sanitizeInput(email).toLowerCase();
    const sanitizedPassword = sanitizeInput(password);
    
    if (!validateEmail(sanitizedEmail)) {
      throw new Error('Invalid email format');
    }
    
    const passwordValidation = validatePassword(sanitizedPassword);
    if (!passwordValidation.isValid) {
      throw new Error(`Password requirements not met: ${passwordValidation.errors.join(', ')}`);
    }
    
    if (sanitizedName.length < 2) {
      throw new Error('Name must be at least 2 characters long');
    }
    
    const userCredential = await createUserWithEmailAndPassword(auth, sanitizedEmail, sanitizedPassword);
    await updateProfile(userCredential.user, { displayName: sanitizedName });
    
    // Send welcome email
    try {
      if ((window as any).emailjs) {
        await (window as any).emailjs.send("service_rbhfujj", "template_vo0h1c8", {
          name: sanitizedName,
          to_email: sanitizedEmail,
          user_email: sanitizedEmail
        });
        console.log('Welcome email sent successfully to:', sanitizedEmail);
      }
    } catch (emailError) {
      console.log('Welcome email failed to send:', emailError);
    }
    
    // Manually update the user state to ensure the name is displayed immediately
    setUser({
      id: userCredential.user.uid,
      name: sanitizedName,
      email: userCredential.user.email || '',
      points: 0,
      level: 1,
      badges: [],
      streak: 0
    });
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        signup,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};