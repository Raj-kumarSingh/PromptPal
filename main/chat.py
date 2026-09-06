from main.api_client import GroqClient


class ChatManager:
    """Sends a conversation's message history to the AI client and returns a reply."""

    def __init__(self):
        self.client = GroqClient()

    def get_response(self, messages):
        """
        Get an AI response for a conversation.

        :param messages: Full message history as a list of {"role", "content"} dicts,
                          oldest first, ending with the latest user message.
        :return: AI response as a string.
        """
        return self.client.get_response(messages)
