import { expect } from 'e2e'

import { test } from './support/test.ts'

test.describe('AI Assistant', () => {
  test('Can send a message to the assistant and receive a response', async ({
    screen,
    context,
    ref,
  }) => {
    // Skip the test if the OPENAI_API_KEY is not set
    test.skip(!process.env.OPENAI_API_KEY, 'OPENAI_API_KEY is not set')

    await screen.navigate(`/project/${ref}`)

    // Wait for the page to load
    await expect(screen.getByRole('heading', { level: 1 })).toBeVisible()

    // Click the assistant button to open the assistant panel
    await screen.locator('#assistant-trigger').click()

    // Wait for the assistant panel to be visible
    await expect(
      screen.getByRole('heading', 'Chat with your project', { exact: false })
    ).toBeVisible()

    // Type "hello" in the chat input
    const chatInput = screen.getByRole(
      'textbox',
      'Ask about your data, troubleshoot an issue, or explore your project...',
      { exact: false }
    )
    await chatInput.fill('hello')

    const responsePromise = context.waitForResponse(
      (response) =>
        response.url.includes('/api/ai/sql/generate-v4') && response.request.method === 'POST',
      { timeout: 60000 }
    )

    // Click the send message button
    const sendButton = screen.getByRole('button', 'Send message', { exact: false })
    await sendButton.click()

    // Wait for the API request to complete
    const response = await responsePromise

    // Verify the response was successful
    expect(response.status).toBe(200)

    // AI response has values
    const body = await response.text()
    expect(body).toContain('data')
  })
})
