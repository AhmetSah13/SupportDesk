// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const login = vi.fn();
const replace = vi.fn();
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ status: 'anonymous', login, register: vi.fn() }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const { AuthForm } = await import('@/components/auth-form');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AuthForm (login)', () => {
  it('validates input before calling the API', async () => {
    render(<AuthForm mode="login" />);
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeTruthy();
    expect(screen.getByText('Password is required')).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it('submits valid credentials and shows API errors without leaking details', async () => {
    login.mockRejectedValueOnce(new Error('Invalid email or password'));
    render(<AuthForm mode="login" />);
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'owner@acme.test' } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(login).toHaveBeenCalledWith('owner@acme.test', 'wrong'));
    expect((await screen.findByRole('alert')).textContent).toBe('Invalid email or password');
    expect(replace).not.toHaveBeenCalled();
  });
});
