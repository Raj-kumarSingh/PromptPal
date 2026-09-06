# main/utils.py

TITLE_MAX_LENGTH = 50


def make_conversation_title(first_message):
    """Turn a user's first message into a short, sensible conversation title."""
    title = ' '.join(first_message.split())  # collapse whitespace/newlines
    if len(title) <= TITLE_MAX_LENGTH:
        return title
    return title[:TITLE_MAX_LENGTH].rstrip() + '…'
