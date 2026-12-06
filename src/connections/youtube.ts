import httpClient from "@root/http-client";

class YouTube {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  public getMusicVideo = async (query: string, artist: string) => {
    const { data } = await httpClient().get(
      `https://www.googleapis.com/youtube/v3/search?key=${
        this.token
      }&order=relevance&videoDefinition=high&type=video&maxResults=1&part=snippet&q=${artist}+VEVO+${encodeURIComponent(
        query.replace(" ", "+"),
      )}`,
    );
    try {
      const videoPath = data.items[0].id.videoId;
      if (videoPath) {
        return `https://www.youtube.com/watch?v=${videoPath}`;
      }
    } catch (e) {
      console.error(e);
    }
    return;
  };

  /** A video's title. Costs 1 unit of the daily Data API quota (a search costs 100). */
  public getVideoTitle = async (videoId: string): Promise<string | null> => {
    const { data } = await httpClient().get(
      `https://www.googleapis.com/youtube/v3/videos?key=${this.token}&part=snippet&id=${encodeURIComponent(videoId)}`,
    );
    return data?.items?.[0]?.snippet?.title ?? null;
  };
}

const api = new YouTube(process.env.YOUTUBE_TOKEN!);

export default api;
