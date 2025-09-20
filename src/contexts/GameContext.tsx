import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import {
  UserProgress,
  Badge,
  Challenge,
  awardPoints,
  checkBadgeEarned,
  getDailyChallenges,
  saveUserProgress,
  loadUserProgress,
  initializeUserProgress
} from '@/lib/gameLogic';
import { useToast } from '@/hooks/use-toast';
import { 
  getDailyChallenges as apiGetDailyChallenges,
  completeChallenge as apiCompleteChallenge,
  getQuizzes as apiGetQuizzes,
  submitQuiz as apiSubmitQuiz,
  getUserProgress as apiGetUserProgress,
  getLeaderboard as apiGetLeaderboard
} from '@/lib/api';

interface GameContextType {
  progress: UserProgress;
  challenges: Challenge[];
  awardPointsToUser: (points: number, reason: string) => void;
  completeChallenge: (challengeId: string) => void;
  completeQuiz: (score: number, maxScore: number, category?: string) => void;
  refreshChallenges: () => void;
  getLeaderboard: (period: 'weekly' | 'monthly') => any[];
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const [progress, setProgress] = useState<UserProgress>(initializeUserProgress());
  const [challenges, setChallenges] = useState<Challenge[]>([]);

  // Load user progress when authenticated
  useEffect(() => {
    const loadProgress = async () => {
      if (isAuthenticated && user) {
        try {
          // Try to get progress from backend first
          const response = await apiGetUserProgress();
          if (response.success && response.progress) {
            // Convert backend progress to frontend format
            const backendProgress: UserProgress = {
              totalPoints: response.progress.totalPoints,
              level: response.progress.level,
              badges: response.progress.earnedBadges.map(eb => ({
                id: eb.badge.id,
                name: eb.badge.name,
                description: eb.badge.description,
                icon: eb.badge.icon,
                points: eb.badge.points,
                earned: true,
                earnedAt: eb.earnedAt
              })),
              streak: response.progress.streak,
              lastActivity: response.progress.lastActivity
            };
            setProgress(backendProgress);
            saveUserProgress(backendProgress);
          } else {
            throw new Error('No progress from backend');
          }
        } catch (error) {
          console.log('Backend not available, using local storage');
          // Fallback to local storage
          const savedProgress = loadUserProgress();
          if (savedProgress) {
            // Don't update streak here - let activity-based updates handle it
            setProgress(savedProgress);
          } else {
            // Initialize with user data from auth
            const initialProgress: UserProgress = {
              totalPoints: user.totalPoints || 0,
              level: user.level || 1,
              badges: user.badges?.map(b => ({
                id: b.name.toLowerCase().replace(/\s+/g, '-'),
                name: b.name,
                description: `Earned ${b.points} points`,
                icon: '🏆',
                points: b.points,
                earned: true,
                earnedAt: b.earnedAt
              })) || [],
              streak: 1, // Start with 1 day streak
              lastActivity: new Date().toISOString()
            };
            setProgress(initialProgress);
            saveUserProgress(initialProgress);
          }
        }
        
        // Load daily challenges
        try {
          const challengesResponse = await apiGetDailyChallenges();
          if (challengesResponse.success && challengesResponse.challenges) {
            // Convert backend challenges to frontend format
            const backendChallenges: Challenge[] = challengesResponse.challenges.map(c => ({
              id: c.id,
              title: c.title,
              description: c.description,
              points: c.points,
              completed: false, // Will be updated based on user progress
              category: c.category
            }));
            setChallenges(backendChallenges);
          } else {
            throw new Error('No challenges from backend');
          }
        } catch (error) {
          console.log('Backend not available, using local challenges');
          setChallenges(getDailyChallenges());
        }
      }
    };

    loadProgress();
  }, [isAuthenticated, user]);

  const updateLeaderboard = (userProgress: UserProgress) => {
    const leaderboardData = {
      name: user?.name || 'Anonymous',
      points: userProgress.totalPoints,
      level: userProgress.level,
      streak: userProgress.streak,
      badges: userProgress.badges.length,
      lastActivity: userProgress.lastActivity
    };
    
    // Store in localStorage for real-time updates
    const existingLeaderboard = JSON.parse(localStorage.getItem('leaderboard') || '[]');
    const userIndex = existingLeaderboard.findIndex(p => p.name === leaderboardData.name);
    
    if (userIndex >= 0) {
      existingLeaderboard[userIndex] = leaderboardData;
    } else {
      existingLeaderboard.push(leaderboardData);
    }
    
    // Sort by points descending
    existingLeaderboard.sort((a, b) => b.points - a.points);
    localStorage.setItem('leaderboard', JSON.stringify(existingLeaderboard));
  };

  const awardPointsToUser = (points: number, reason: string) => {
    const result = awardPoints(progress.totalPoints, points);
    const newBadges = checkBadgeEarned(progress, 'challenge-complete');
    
    // Calculate streak for challenge completion
    const now = new Date();
    const lastActivityDate = new Date(progress.lastActivity);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const lastDate = new Date(lastActivityDate.getFullYear(), lastActivityDate.getMonth(), lastActivityDate.getDate());
    const daysDiff = Math.floor((today.getTime() - lastDate.getTime()) / (24 * 60 * 60 * 1000));
    
    let newStreak = progress.streak;
    if (progress.streak === 0 || daysDiff > 1) {
      // First activity or gap - start/reset to 1
      newStreak = 1;
    } else if (daysDiff === 0) {
      // Same day - maintain streak (but ensure minimum 1)
      newStreak = Math.max(progress.streak, 1);
    } else if (daysDiff === 1) {
      // Yesterday - increment streak
      newStreak = progress.streak + 1;
    }
    
    const updatedProgress: UserProgress = {
      ...progress,
      totalPoints: result.totalPoints,
      level: result.newLevel,
      badges: [...progress.badges, ...newBadges],
      streak: newStreak,
      lastActivity: new Date().toISOString()
    };

    setProgress(updatedProgress);
    saveUserProgress(updatedProgress);
    updateLeaderboard(updatedProgress);

    toast({
      title: `+${points} Points! 🎉`,
      description: reason,
    });

    if (result.leveledUp) {
      toast({
        title: `Level Up! 🚀`,
        description: `You reached level ${result.newLevel}!`,
      });
    }

    newBadges.forEach(badge => {
      toast({
        title: `Badge Earned! ${badge.icon}`,
        description: `${badge.name}: ${badge.description}`,
      });
    });
  };

  const completeChallenge = async (challengeId: string) => {
    const challenge = challenges.find(c => c.id === challengeId);
    if (!challenge || challenge.completed) return;

    setChallenges(prev => 
      prev.map(c => 
        c.id === challengeId ? { ...c, completed: true } : c
      )
    );

    awardPointsToUser(challenge.points, `Completed: ${challenge.title}`);
  };

  const completeQuiz = (score: number, maxScore: number, category?: string) => {
    const percentage = (score / maxScore) * 100;
    const basePoints = score * 20;
    const bonusPoints = percentage >= 90 ? 50 : percentage >= 70 ? 25 : 0;
    const totalPoints = basePoints + bonusPoints;

    // Calculate new streak - ensure first activity shows 1 day
    const now = new Date();
    const lastActivityDate = new Date(progress.lastActivity);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const lastDate = new Date(lastActivityDate.getFullYear(), lastActivityDate.getMonth(), lastActivityDate.getDate());
    const daysDiff = Math.floor((today.getTime() - lastDate.getTime()) / (24 * 60 * 60 * 1000));
    
    let newStreak = progress.streak;
    if (progress.streak === 0 || daysDiff > 1) {
      // First activity or gap - start/reset to 1
      newStreak = 1;
    } else if (daysDiff === 0) {
      // Same day - maintain streak (but ensure minimum 1)
      newStreak = Math.max(progress.streak, 1);
    } else if (daysDiff === 1) {
      // Yesterday - increment streak
      newStreak = progress.streak + 1;
    }

    const result = awardPoints(progress.totalPoints, totalPoints);
    const newBadges = checkBadgeEarned(progress, 'quiz-complete', { category });
    
    const updatedProgress: UserProgress = {
      ...progress,
      totalPoints: result.totalPoints,
      level: result.newLevel,
      badges: [...progress.badges, ...newBadges],
      streak: newStreak,
      lastActivity: new Date().toISOString()
    };

    setProgress(updatedProgress);
    saveUserProgress(updatedProgress);
    updateLeaderboard(updatedProgress);

    toast({
      title: `+${totalPoints} Points! 🎉`,
      description: `Quiz completed with ${percentage.toFixed(0)}% score`,
    });

    if (result.leveledUp) {
      toast({
        title: `Level Up! 🚀`,
        description: `You reached level ${result.newLevel}!`,
      });
    }

    newBadges.forEach(badge => {
      toast({
        title: `Badge Earned! ${badge.icon}`,
        description: `${badge.name}: ${badge.description}`,
      });
    });
  };

  const refreshChallenges = () => {
    setChallenges(getDailyChallenges());
  };

  const getLeaderboard = (period: 'weekly' | 'monthly') => {
    const leaderboard = JSON.parse(localStorage.getItem('leaderboard') || '[]');
    const now = new Date();
    
    return leaderboard
      .filter(player => {
        const lastActivity = new Date(player.lastActivity);
        const daysDiff = Math.floor((now.getTime() - lastActivity.getTime()) / (1000 * 60 * 60 * 24));
        
        if (period === 'weekly') {
          return daysDiff <= 7;
        } else {
          return daysDiff <= 30;
        }
      })
      .sort((a, b) => b.points - a.points)
      .map((player, index) => ({
        ...player,
        rank: index + 1,
        avatar: '🌱',
        challengesCompleted: Math.floor(player.points / 50),
        quizzesCompleted: Math.floor(player.points / 100)
      }));
  };

  return (
    <GameContext.Provider
      value={{
        progress,
        challenges,
        awardPointsToUser,
        completeChallenge,
        completeQuiz,
        refreshChallenges,
        getLeaderboard
      }}
    >
      {children}
    </GameContext.Provider>
  );
};

export const useGame = () => {
  const context = useContext(GameContext);
  if (context === undefined) {
    throw new Error('useGame must be used within a GameProvider');
  }
  return context;
};