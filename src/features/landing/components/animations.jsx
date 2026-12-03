import { motion } from 'framer-motion';

export const MUNTINLUPA_BARANGAYS = [
  'Alabang',
  'Ayala Alabang',
  'Bayanan',
  'Buli',
  'Cupang',
  'Poblacion',
  'Putatan',
  'Sucat',
  'Tunasan',
];

export const STANDARD_VISIT_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
];

export const LANDING_EASE = [0.22, 1, 0.36, 1];

export const staggerContainer = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.08,
    },
  },
};

export const staggerItem = {
  initial: { opacity: 0, y: 20 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.55,
      ease: LANDING_EASE,
    },
  },
};

export const heroStagger = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.1,
    },
  },
};

export const heroItem = {
  initial: { opacity: 0, y: 18 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.55,
      ease: LANDING_EASE,
    },
  },
};

/**
 * Scroll-triggered blur-to-clear heading / block reveal.
 * Uses amount: 'some' so tall sections reveal reliably across viewports.
 */
export const BlurReveal = ({
  as = 'div',
  children,
  className = '',
  delay = 0,
  immediate = false,
  ...rest
}) => {
  const MotionTag = motion[as] || motion.div;

  if (immediate) {
    return (
      <MotionTag
        initial={{ opacity: 0, y: 16, filter: 'blur(8px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.6, delay, ease: LANDING_EASE }}
        className={className}
        {...rest}
      >
        {children}
      </MotionTag>
    );
  }

  return (
    <MotionTag
      initial={{ opacity: 0, y: 18, filter: 'blur(8px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.6, delay, ease: LANDING_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </MotionTag>
  );
};

export const Eyebrow = ({ children, dark = false, className = '' }) => (
  <p
    className={`inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] ${
      dark ? 'text-[#F7C948]' : 'text-[#0D7A7A]'
    } ${className}`}
  >
    <span
      aria-hidden="true"
      className={`inline-block h-2 w-2 rounded-full shrink-0 ${
        dark ? 'bg-[#F7C948]' : 'bg-[#0D7A7A]'
      }`}
    />
    <span>{children}</span>
  </p>
);
